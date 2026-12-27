//! What happened in a player's games, position by position, whatever the move order. This is
//! only what was observed: the profile keeps its own weighted repertoire to choose moves.
use crate::{engine::parse_fen_to_position, game::position_key, profile::ProfileSample};
use crate::{error::Error, profile::SampleResult};
use serde::Serialize;
use shakmaty::{san::SanPlus, uci::UciMove, Chess, Position};
use specta::Type;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Tally {
    /// From the point of view of the player the games belong to.
    wins: u32,
    draws: u32,
    losses: u32,
    /// The most recent day, as YYYY.MM.DD.
    last: String,
    /// Median thinking time, for the player's own moves with enough clock readings.
    seconds: Option<f32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryMove {
    uci: String,
    san: String,
    tally: Tally,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PositionHistory {
    tally: Tally,
    /// Most played first. A game can end in the position, so they may add up to less.
    moves: Vec<HistoryMove>,
}

struct GameInfo {
    white: bool,
    result: SampleResult,
    date: String,
}

struct Visit {
    game: u32,
    uci: Option<String>,
    seconds: Option<f32>,
}

pub struct PositionMemory {
    games: Vec<GameInfo>,
    positions: HashMap<String, Vec<Visit>>,
}

/// Clock readings needed to speak of a usual thinking time.
const TIMED_MOVES: usize = 3;

impl PositionMemory {
    pub fn new(samples: &[ProfileSample]) -> Self {
        let mut memory = Self {
            games: Vec::new(),
            positions: HashMap::new(),
        };
        for sample in samples {
            let Some((mut pos, moves)) = crate::profile::replay(&sample.line) else {
                continue;
            };
            let game = memory.games.len() as u32;
            memory.games.push(GameInfo {
                white: sample.white,
                result: sample.result,
                date: sample.date.clone(),
            });
            // A repeated position counts once per game, with the first decision.
            let mut seen = HashSet::new();
            let mut own = 0;
            for mv in moves.into_iter().map(Some).chain([None]) {
                let key = position_key(&pos);
                let mine = pos.turn().is_white() == sample.white;
                if seen.insert(key.clone()) {
                    memory.positions.entry(key).or_default().push(Visit {
                        game,
                        uci: mv.map(|m| UciMove::from_standard(m).to_string()),
                        seconds: mine
                            .then(|| sample.seconds.get(own).copied().flatten())
                            .flatten(),
                    });
                }
                own += usize::from(mine);
                if let Some(mv) = mv {
                    pos.play_unchecked(mv);
                }
            }
        }
        memory
    }

    fn tally<'a>(&self, visits: impl Iterator<Item = &'a Visit>) -> Tally {
        let mut tally = Tally::default();
        let mut seconds = Vec::new();
        for visit in visits {
            let game = &self.games[visit.game as usize];
            match game.result {
                SampleResult::Won => tally.wins += 1,
                SampleResult::Drawn => tally.draws += 1,
                SampleResult::Lost => tally.losses += 1,
            }
            if game.date > tally.last {
                tally.last.clone_from(&game.date);
            }
            seconds.extend(visit.seconds);
        }
        if seconds.len() >= TIMED_MOVES {
            seconds.sort_by(f32::total_cmp);
            tally.seconds = Some(seconds[seconds.len() / 2]);
        }
        tally
    }

    /// The games of the player with this color that went through the position.
    pub fn at(&self, pos: &Chess, white: bool) -> PositionHistory {
        let visits: Vec<_> = self
            .positions
            .get(&position_key(pos))
            .into_iter()
            .flatten()
            .filter(|v| self.games[v.game as usize].white == white)
            .collect();
        let mut by_move: HashMap<&String, Vec<&Visit>> = HashMap::new();
        for visit in &visits {
            if let Some(uci) = &visit.uci {
                by_move.entry(uci).or_default().push(visit);
            }
        }
        let mut moves: Vec<_> = by_move
            .into_iter()
            .filter_map(|(uci, visits)| {
                let mv = uci.parse::<UciMove>().ok()?.to_move(pos).ok()?;
                Some(HistoryMove {
                    uci: uci.clone(),
                    san: SanPlus::from_move(pos.clone(), mv).to_string(),
                    tally: self.tally(visits.into_iter()),
                })
            })
            .collect();
        let games = |t: &Tally| t.wins + t.draws + t.losses;
        moves.sort_by(|a, b| {
            games(&b.tally)
                .cmp(&games(&a.tally))
                .then_with(|| b.tally.last.cmp(&a.tally.last))
                .then_with(|| a.uci.cmp(&b.uci))
        });
        PositionHistory {
            tally: self.tally(visits.into_iter()),
            moves,
        }
    }
}

/// The last memories built: one for each tab in use, and a few filters tried before.
const KEPT: usize = 8;

#[derive(Default)]
pub struct Memories(Mutex<VecDeque<(String, Arc<PositionMemory>)>>);

impl Memories {
    pub fn insert(&self, id: String, memory: PositionMemory) {
        let mut kept = self.0.lock().expect("position memories poisoned");
        kept.retain(|(key, _)| *key != id);
        kept.push_back((id, Arc::new(memory)));
        while kept.len() > KEPT {
            kept.pop_front();
        }
    }

    pub fn get(&self, id: &str) -> Option<Arc<PositionMemory>> {
        let mut kept = self.0.lock().expect("position memories poisoned");
        let at = kept.iter().position(|(key, _)| key == id)?;
        let found = kept.remove(at)?;
        let memory = found.1.clone();
        kept.push_back(found);
        Some(memory)
    }
}

/// The history of a position in the games of `build_player_profile(.., memory)`. Null when
/// that memory is gone and the profile has to be built again.
#[tauri::command]
#[specta::specta]
pub async fn position_history(
    memory: String,
    fen: String,
    white: bool,
    state: tauri::State<'_, crate::AppState>,
) -> Result<Option<PositionHistory>, Error> {
    let pos = parse_fen_to_position(&fen)?;
    Ok(state
        .position_memories
        .get(&memory)
        .map(|memory| memory.at(&pos, white)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(line: &str, white: bool, result: &str, date: &str) -> ProfileSample {
        serde_json::from_value(serde_json::json!({
            "line": format!("{}\n{line}", shakmaty::fen::Fen::default()),
            "white": white, "result": result, "date": date, "rapid": true, "rating": 1500,
            "errors": [], "seconds": [2.0, 4.0, 6.0, 8.0], "pressure": []
        }))
        .unwrap()
    }

    fn after(line: &str) -> Chess {
        let (mut pos, moves) =
            crate::profile::replay(&format!("{}\n{line}", shakmaty::fen::Fen::default())).unwrap();
        moves.into_iter().for_each(|m| pos.play_unchecked(m));
        pos
    }

    #[test]
    fn transpositions_add_up_for_one_color_and_repetitions_count_once() {
        let memory = PositionMemory::new(&[
            game("g1f3 d7d5 d2d4 g8f6 c2c4", true, "won", "2026.03.01"),
            game("d2d4 g8f6 g1f3 d7d5 c2c4", true, "drawn", "2026.05.01"),
            game("d2d4 d7d5 g1f3 g8f6 b1c3", true, "lost", "2026.04.01"),
            game("d2d4 g8f6 g1f3 d7d5 c2c4", false, "won", "2026.06.01"),
            game("g1f3 g8f6 f3g1 f6g8 e2e4", true, "lost", "2026.02.01"),
        ]);
        let here = memory.at(&after("d2d4 d7d5 g1f3 g8f6"), true);
        assert_eq!(
            (here.tally.wins, here.tally.draws, here.tally.losses),
            (1, 1, 1)
        );
        assert_eq!(here.tally.last, "2026.05.01");
        assert_eq!(here.tally.seconds, Some(6.));
        let moves: Vec<_> = here.moves.iter().map(|m| m.san.as_str()).collect();
        assert_eq!(moves, ["c4", "Nc3"]);
        assert_eq!(here.moves[0].tally.seconds, None);
        // The start comes twice in the last game, and only its first move counts.
        let start = memory.at(&Chess::default(), true);
        assert_eq!(start.moves.iter().map(|m| m.tally.losses).sum::<u32>(), 2);
        assert!(start.moves.iter().all(|m| m.san != "e4"));
        // The last position of a game has a result and no move.
        let end = memory.at(&after("d2d4 d7d5 g1f3 g8f6 b1c3"), true);
        assert_eq!((end.tally.losses, end.moves.len()), (1, 0));
        assert_eq!(memory.at(&after("a2a3"), true), PositionHistory::default());
    }

    #[test]
    fn only_the_last_memories_are_kept() {
        let memories = Memories::default();
        for id in 0..KEPT + 1 {
            memories.insert(id.to_string(), PositionMemory::new(&[]));
            assert!(memories.get("0").is_some());
        }
        assert!(memories.get("1").is_none());
        assert!(memories.get(&KEPT.to_string()).is_some());
    }
}
