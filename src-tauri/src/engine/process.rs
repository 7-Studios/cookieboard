use std::{fmt::Display, path::PathBuf, process::Stdio};

use log::error;
use serde::{Deserialize, Serialize};
use specta::Type;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout, Command},
};
use vampirc_uci::UciMessage;

use crate::error::Error;

use super::{normalize_uci_moves_for_fen, types::GoMode};

#[cfg(target_os = "windows")]
pub const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Type)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub enum EngineLog {
    Gui(String),
    Engine(String),
}

pub type EngineReader = Lines<BufReader<ChildStdout>>;

pub struct BaseEngine {
    pub stdin: ChildStdin,
    pub reader: Option<EngineReader>,
    #[allow(dead_code)]
    child: Child,
    logs: Vec<EngineLog>,
}

/// CPU priority of an engine process. Reports the user starts run at `High`; the
/// account analysis queue uses the priority chosen in its settings.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum EnginePriority {
    /// The OS default, like any other app: fastest, competes with what the user is doing.
    #[default]
    High,
    /// Lowest nice / below normal: still on the fast cores, yields the CPU to the user.
    Normal,
    /// Background: macOS keeps it on the efficiency cores (cooler, less battery, but on
    /// an M4 ~20% slower per game and ~6 plies shallower); idle priority on Windows.
    Low,
}

#[cfg(target_os = "windows")]
const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
#[cfg(target_os = "windows")]
const IDLE_PRIORITY_CLASS: u32 = 0x0000_0040;

/// Best effort: a failure leaves the engine at the default priority.
#[cfg(unix)]
fn set_priority(pid: u32, priority: EnginePriority) {
    if priority == EnginePriority::High {
        return;
    }
    // SAFETY: setpriority only reads its integer arguments.
    unsafe {
        libc::setpriority(libc::PRIO_PROCESS as _, pid as _, 19);
        #[cfg(target_os = "macos")]
        if priority == EnginePriority::Low {
            libc::setpriority(libc::PRIO_DARWIN_PROCESS, pid as _, libc::PRIO_DARWIN_BG);
        }
    }
}

impl BaseEngine {
    pub async fn spawn(path: PathBuf) -> Result<Self, Error> {
        Self::spawn_with(path, EnginePriority::High).await
    }

    pub async fn spawn_with(path: PathBuf, priority: EnginePriority) -> Result<Self, Error> {
        let mut command = Command::new(&path);
        command.current_dir(path.parent().unwrap_or(&path));
        command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        command.creation_flags(
            CREATE_NO_WINDOW
                | match priority {
                    EnginePriority::High => 0,
                    EnginePriority::Normal => BELOW_NORMAL_PRIORITY_CLASS,
                    EnginePriority::Low => IDLE_PRIORITY_CLASS,
                },
        );

        let mut child = command.spawn()?;

        #[cfg(unix)]
        if let Some(pid) = child.id() {
            set_priority(pid, priority);
        }

        let stdin = child.stdin.take().ok_or(Error::NoStdin)?;
        let stdout = child.stdout.take().ok_or(Error::NoStdout)?;
        let reader = BufReader::new(stdout).lines();

        if let Some(stderr) = child.stderr.take() {
            tokio::spawn(async move {
                let mut stderr_reader = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = stderr_reader.next_line().await {
                    error!("Engine stderr: {}", line);
                }
            });
        }

        Ok(Self {
            stdin,
            reader: Some(reader),
            child,
            logs: Vec::new(),
        })
    }

    pub fn take_reader(&mut self) -> Option<EngineReader> {
        self.reader.take()
    }

    pub fn reader_mut(&mut self) -> Option<&mut EngineReader> {
        self.reader.as_mut()
    }

    pub fn get_logs(&self) -> Vec<EngineLog> {
        self.logs.clone()
    }

    fn log_gui(&mut self, cmd: &str) {
        self.logs.push(EngineLog::Gui(format!("{}\n", cmd)));
    }

    pub fn log_engine(&mut self, line: &str) {
        self.logs.push(EngineLog::Engine(line.to_string()));
    }

    pub async fn init_uci(&mut self) -> Result<(), Error> {
        self.send("uci").await?;
        self.wait_for("uciok").await?;
        self.send("isready").await?;
        self.wait_for("readyok").await?;
        Ok(())
    }

    pub async fn send(&mut self, cmd: &str) -> Result<(), Error> {
        self.log_gui(cmd);
        let msg = format!("{}\n", cmd);
        self.stdin.write_all(msg.as_bytes()).await?;
        Ok(())
    }

    pub async fn wait_for(&mut self, expected: &str) -> Result<(), Error> {
        loop {
            let line = {
                let reader = self.reader.as_mut().ok_or(Error::EngineDisconnected)?;
                reader.next_line().await?
            };
            let Some(line) = line else {
                return Err(Error::EngineDisconnected);
            };
            self.logs.push(EngineLog::Engine(line.clone()));
            if line.starts_with(expected) {
                return Ok(());
            }
        }
    }

    pub async fn set_option<T>(&mut self, name: &str, value: T) -> Result<(), Error>
    where
        T: Display,
    {
        let cmd = format!("setoption name {} value {}", name, value);
        self.send(&cmd).await
    }

    pub async fn set_position(&mut self, fen: &str, moves: &[String]) -> Result<(), Error> {
        let normalized_moves = normalize_uci_moves_for_fen(fen, moves)?;
        let cmd = if moves.is_empty() {
            format!("position fen {}", fen)
        } else {
            format!("position fen {} moves {}", fen, normalized_moves.join(" "))
        };
        self.send(&cmd).await
    }

    pub async fn go(&mut self, mode: &GoMode) -> Result<(), Error> {
        let cmd = mode.to_uci_string();
        self.send(&cmd).await
    }

    pub async fn stop(&mut self) -> Result<(), Error> {
        self.send("stop").await
    }

    pub async fn quit(&mut self) -> Result<(), Error> {
        self.send("quit").await
    }

    pub async fn wait_for_bestmove(&mut self) -> Result<String, Error> {
        self.read_bestmove(None).await
    }

    pub async fn read_bestmove(
        &mut self,
        mut candidates: Option<&mut Vec<(String, i32)>>,
    ) -> Result<String, Error> {
        use vampirc_uci::{uci::ScoreValue, UciInfoAttribute};
        let mut depth = 0;
        let mut previous = Vec::new();
        let reader = self.reader.as_mut().ok_or(Error::EngineDisconnected)?;
        while let Some(line) = reader.next_line().await? {
            self.logs.push(EngineLog::Engine(line.clone()));
            let message = vampirc_uci::parse_one(&line);
            if let UciMessage::BestMove { best_move, .. } = message {
                if let Some(rows) = candidates {
                    // A timed search can finish partway through an iteration.
                    if rows.len() < previous.len() {
                        *rows = previous;
                    }
                }
                return Ok(best_move.to_string());
            }
            if let (Some(rows), UciMessage::Info(attrs)) = (candidates.as_deref_mut(), message) {
                let (mut d, mut first, mut value) = (0, None, None);
                for attr in attrs {
                    match attr {
                        UciInfoAttribute::Depth(n) => d = n,
                        UciInfoAttribute::Pv(pv) => first = pv.first().map(ToString::to_string),
                        UciInfoAttribute::Score(score) => {
                            value = Some(match score.value {
                                ScoreValue::Cp(cp) => cp.clamp(-9000, 9000),
                                ScoreValue::Mate(n) => n.signum() * 10000 - n,
                            })
                        }
                        _ => {}
                    }
                }
                if let (Some(uci), Some(score)) = (first, value) {
                    if d < depth {
                        continue;
                    }
                    if d > depth {
                        previous = std::mem::take(rows);
                        depth = d;
                    }
                    rows.retain(|(m, _)| *m != uci);
                    rows.push((uci, score));
                }
            }
        }
        Err(Error::EngineDisconnected)
    }

    pub fn kill_sync(&mut self) {
        let _ = self.child.start_kill();
    }
}

impl Drop for BaseEngine {
    fn drop(&mut self) {
        let _ = self.child.start_kill();
    }
}
