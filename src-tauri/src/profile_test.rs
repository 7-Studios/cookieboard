//! How well a profile predicts games it has not seen. The model is built with the older
//! games only and asked about positions of the most recent ones, next to simpler references.
use crate::{
    engine::{BaseEngine, EnginePriority, GoMode},
    error::Error,
    profile::{held_out, phase, replay, PlayerProfile, ProfileSample},
};
use serde::Serialize;
use shakmaty::{uci::UciMove, Chess, Move, Position, Role};
use specta::Type;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

/// Matching moves are counted for each way of guessing the player's move.
#[derive(Clone, Debug, Default, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PhaseTest {
    positions: u32,
    /// The move the profile finds most likely.
    profile: u32,
    /// The most frequent move of the repertoire; an unknown position is a miss.
    repertoire: u32,
    /// The best move of the engine, which is also the likeliest for the rating alone.
    engine: u32,
    /// Chance given to the move played, added up: by the profile and by the rating alone.
    profile_chance: f32,
    rating_chance: f32,
}

/// Share of the tested positions: what the player did and what the profile would do.
#[derive(Clone, Copy, Debug, Default, Serialize, Type)]
pub struct Habit {
    player: f32,
    profile: f32,
}

#[derive(Clone, Debug, Default, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfileTest {
    games: u32,
    phases: [PhaseTest; 3],
    captures: Habit,
    checks: Habit,
    pawn_moves: Habit,
}

struct Case {
    pos: Chess,
    fen: String,
    moves: Vec<String>,
    played: Move,
}

/// Positions tested in each phase, spread over all the test games.
const PER_PHASE: usize = 70;
const NODES: u32 = 30_000;

fn cases(samples: &[ProfileSample]) -> [Vec<Case>; 3] {
    let mut all: [Vec<Case>; 3] = Default::default();
    for sample in samples {
        let Some((mut pos, moves)) = replay(&sample.line) else {
            continue;
        };
        let fen = sample.line.split('\n').next().unwrap_or_default();
        let mut line = Vec::new();
        for (ply, mv) in moves.into_iter().enumerate() {
            if pos.turn().is_white() == sample.white && pos.legal_moves().len() > 1 {
                all[phase(&pos, ply)].push(Case {
                    pos: pos.clone(),
                    fen: fen.to_owned(),
                    moves: line.clone(),
                    played: mv,
                });
            }
            line.push(UciMove::from_standard(mv).to_string());
            pos.play_unchecked(mv);
        }
    }
    all.map(|cases| {
        let step = (cases.len() as f32 / PER_PHASE as f32).max(1.);
        cases
            .into_iter()
            .enumerate()
            .filter(|(i, _)| (*i as f32 % step) < 1.)
            .map(|(_, case)| case)
            .take(PER_PHASE)
            .collect()
    })
}

fn habits(pos: &Chess, mv: Move) -> [bool; 3] {
    let mut next = pos.clone();
    next.play_unchecked(mv);
    [mv.is_capture(), next.is_check(), mv.role() == Role::Pawn]
}

async fn run(
    samples: Vec<ProfileSample>,
    engine: PathBuf,
    cancelled: &AtomicBool,
) -> Result<Option<ProfileTest>, Error> {
    let test_games = held_out(samples.len());
    let mut result = ProfileTest {
        games: test_games as u32,
        ..Default::default()
    };
    if test_games == 0 {
        return Ok(Some(result));
    }
    let (model, cases) = tokio::task::spawn_blocking(move || {
        let split = samples.len() - test_games;
        (
            PlayerProfile::fit(&samples[..split]),
            cases(&samples[split..]),
        )
    })
    .await
    .map_err(|e| std::io::Error::other(e.to_string()))?;

    let mut engine = BaseEngine::spawn_with(engine, EnginePriority::Normal).await?;
    engine.init_uci().await?;
    engine.set_option("Threads", 1).await?;
    engine.set_option("Hash", 16).await?;
    engine.set_option("MultiPV", 10).await?;
    let mut player = [0u32; 3];
    let mut profile = [0f32; 3];
    let total = cases.iter().map(Vec::len).sum::<usize>().max(1) as f32;
    for (stats, cases) in result.phases.iter_mut().zip(cases) {
        for case in cases {
            if cancelled.load(Ordering::Relaxed) {
                let _ = engine.quit().await;
                return Ok(None);
            }
            engine.set_position(&case.fen, &case.moves).await?;
            engine.go(&GoMode::Nodes(NODES)).await?;
            let mut candidates = Vec::new();
            let best = engine.read_bestmove(Some(&mut candidates)).await?;
            let played = UciMove::from_standard(case.played).to_string();
            let chances = model.chances(&case.pos, &case.moves, &candidates, true);
            let plain = model.chances(&case.pos, &case.moves, &candidates, false);
            let likeliest = chances.iter().max_by(|a, b| a.1.total_cmp(b.1));
            stats.positions += 1;
            stats.profile += u32::from(likeliest.is_some_and(|(m, _)| *m == played));
            stats.repertoire += u32::from(model.favourite(&case.pos) == Some(&played));
            stats.engine += u32::from(best == played);
            stats.profile_chance += chances.get(&played).copied().unwrap_or_default();
            stats.rating_chance += plain.get(&played).copied().unwrap_or_default();
            for (sum, on) in player.iter_mut().zip(habits(&case.pos, case.played)) {
                *sum += u32::from(on);
            }
            for (uci, chance) in &chances {
                let Some(mv) = uci
                    .parse::<UciMove>()
                    .ok()
                    .and_then(|m| m.to_move(&case.pos).ok())
                else {
                    continue;
                };
                for (sum, on) in profile.iter_mut().zip(habits(&case.pos, mv)) {
                    *sum += if on { *chance } else { 0. };
                }
            }
        }
    }
    let _ = engine.quit().await;
    let habit = |i: usize| Habit {
        player: player[i] as f32 / total,
        profile: profile[i] / total,
    };
    result.captures = habit(0);
    result.checks = habit(1);
    result.pawn_moves = habit(2);
    Ok(Some(result))
}

/// Null when cancelled with `cancel_analysis(id)`.
#[tauri::command]
#[specta::specta]
pub async fn test_player_profile(
    id: String,
    samples: Vec<ProfileSample>,
    engine: String,
    state: tauri::State<'_, crate::AppState>,
) -> Result<Option<ProfileTest>, Error> {
    let flag = Arc::new(AtomicBool::new(false));
    state.analysis_cancel_flags.insert(id.clone(), flag.clone());
    let result = run(samples, PathBuf::from(engine), &flag).await;
    state.analysis_cancel_flags.remove(&id);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(line: &str) -> ProfileSample {
        serde_json::from_value(serde_json::json!({
            "line": format!("{}\n{line}", shakmaty::fen::Fen::default()),
            "white": true, "result": "won", "date": "2026.01.01", "rapid": true, "rating": 1500,
            "errors": [], "seconds": [], "pressure": []
        }))
        .unwrap()
    }

    #[test]
    fn test_positions_belong_to_the_player_and_spread_over_the_games() {
        let long = vec![game("e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8c5"); 100];
        let cases = cases(&long);
        assert_eq!(cases[0].len(), PER_PHASE);
        assert!(cases[1].is_empty() && cases[2].is_empty());
        assert!(cases[0].iter().all(|c| c.pos.turn().is_white()));
    }

    #[cfg(target_os = "windows")]
    #[tokio::test]
    async fn a_change_of_repertoire_in_the_last_games_is_not_known_beforehand() {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries/stockfish-x86_64-pc-windows-msvc.exe");
        if !path.exists() {
            return;
        }
        let mut games = vec![game("a2a3 e7e5"); 16];
        games.extend(vec![game("h2h4 e7e5"); 4]);
        let flag = AtomicBool::new(false);
        let test = run(games, path.clone(), &flag).await.unwrap().unwrap();
        assert_eq!((test.games, test.phases[0].positions), (4, 4));
        assert_eq!((test.phases[0].profile, test.phases[0].repertoire), (0, 0));
        let same = run(vec![game("a2a3 e7e5"); 20], path.clone(), &flag).await;
        assert_eq!(same.unwrap().unwrap().phases[0].profile, 4);
        flag.store(true, Ordering::Relaxed);
        let stopped = run(vec![game("a2a3 e7e5"); 20], path, &flag).await;
        assert!(stopped.unwrap().is_none());
    }
}
