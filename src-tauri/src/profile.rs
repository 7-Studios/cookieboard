//! A local imitation model. Only the account holder's decisions are observations.
//! Replaying a game also gives us the alternatives the player could have chosen.
use crate::engine::parse_fen_to_position;
use rand::Rng;
use serde::{Deserialize, Serialize};
use shakmaty::{uci::UciMove, Chess, Color, Move, Position, Square};
use specta::Type;
use std::collections::BTreeMap;

#[derive(Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSample {
    line: String,
    white: bool,
    rating: u32,
    // One entry per own move. Missing evaluations never count as correct moves.
    errors: Vec<Option<bool>>,
    seconds: Vec<Option<f32>>,
    pressure: Vec<bool>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfilePhase {
    pub moves: u32,
    captures: u32,
    checks: u32,
    evaluated: u32,
    mistakes: u32,
    median_seconds: Option<f32>,
    weights: [f32; 12],
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PlayerProfile {
    white_games: u32,
    black_games: u32,
    rating: u32,
    reports: u32,
    phases: [ProfilePhase; 3],
    // Position includes side, castling and legal en passant, without move counters.
    book: BTreeMap<String, BTreeMap<String, f32>>,
    test_games: u32,
    tested: u32,
    known: u32,
    hits: u32,
    pressure_moves: u32,
    pressure_errors: u32,
    after_error_moves: u32,
    after_error_errors: u32,
}

fn phase(pos: &Chess, ply: usize) -> usize {
    let board = pos.board();
    let material = board.knights().count()
        + board.bishops().count()
        + 2 * board.rooks().count()
        + 4 * board.queens().count();
    if material <= 6 {
        2
    } else if ply < 20 {
        0
    } else {
        1
    }
}

fn features(pos: &Chess, mv: Move, last: Option<Square>) -> [f32; 12] {
    let mut x = [0.; 12];
    x[mv.role() as usize - 1] = 1.;
    x[6] = mv.is_capture() as u8 as f32;
    let mut next = pos.clone();
    next.play_unchecked(mv);
    x[7] = next.is_check() as u8 as f32;
    x[8] = mv.is_castle() as u8 as f32;
    x[9] = (mv.is_capture() && Some(mv.to()) == last) as u8 as f32;
    let rank = |sq: Square| pos.turn().relative_rank(sq.rank()) as i32;
    x[10] = (rank(mv.to()) - rank(mv.from().unwrap_or(mv.to()))).signum() as f32;
    x[11] = ((2..=5).contains(&(mv.to().file() as i32)) && (2..=5).contains(&rank(mv.to()))) as u8
        as f32;
    x
}

fn dot(a: &[f32; 12], b: &[f32; 12]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

impl ProfilePhase {
    // Online conditional logit. Compare the actual move with the softmax expectation
    // over legal alternatives. A forced capture provides no evidence of aggression.
    fn observe(&mut self, pos: &Chess, chosen: Move, last: Option<Square>, weight: f32) {
        let actual = features(pos, chosen, last);
        self.moves += 1;
        self.captures += actual[6] as u32;
        self.checks += actual[7] as u32;
        let legal = pos.legal_moves();
        if legal.len() <= 1 {
            return;
        }
        let mut expected = [0.; 12];
        let mut total = 0.;
        for mv in legal {
            let x = features(pos, mv, last);
            let probability = dot(&self.weights, &x).clamp(-12., 12.).exp();
            total += probability;
            for (e, v) in expected.iter_mut().zip(x) {
                *e += probability * v;
            }
        }
        let step = weight * 0.12 / (1. + self.moves as f32 / 400.).sqrt();
        for ((w, v), e) in self.weights.iter_mut().zip(actual).zip(expected) {
            *w += step * (v - e / total - 0.015 * *w);
        }
    }
}

fn replay(line: &str) -> Option<(Chess, Vec<Move>)> {
    let (fen, moves) = line.split_once('\n')?;
    let initial = parse_fen_to_position(fen).ok()?;
    let mut pos = initial.clone();
    let mut played = Vec::new();
    for s in moves.split_whitespace() {
        let mv = s.parse::<UciMove>().ok()?.to_move(&pos).ok()?;
        pos.play_unchecked(mv);
        played.push(mv);
    }
    Some((initial, played))
}

impl PlayerProfile {
    // Input is chronological. Freeze the older games for the opening backtest,
    // then include the held-out games in the model used to play.
    fn fit(samples: Vec<ProfileSample>) -> Self {
        let mut model = Self::default();
        let games: Vec<_> = samples
            .into_iter()
            .filter_map(|sample| {
                let (pos, moves) = replay(&sample.line)?;
                let side = Color::from_white(sample.white);
                (moves.len() > usize::from(pos.turn() != side)).then_some((sample, pos, moves))
            })
            .collect();
        let n = games.len();
        let split = if n >= 10 { n - n / 5 } else { n };
        let mut frozen = BTreeMap::new();
        let mut times: [Vec<f32>; 3] = Default::default();
        let mut rating_sum = 0.;
        let mut rating_weight = 0.;
        for (i, (sample, mut pos, moves)) in games.into_iter().enumerate() {
            if i == split {
                frozen = model.book.clone();
            }
            let weight = 2f32.powf((i as f32 + 1. - n as f32) / (n as f32 * 0.5));
            if sample.white {
                model.white_games += 1;
            } else {
                model.black_games += 1;
            }
            if sample.rating > 0 {
                rating_sum += weight * sample.rating as f32;
                rating_weight += weight;
            }
            if i >= split {
                model.test_games += 1;
            }
            let mut last = None;
            let mut evaluated = false;
            for (ply, mv) in moves.into_iter().enumerate() {
                if pos.turn().is_white() == sample.white {
                    let k = ply / 2;
                    let p = phase(&pos, ply);
                    let stats = &mut model.phases[p];
                    stats.observe(&pos, mv, last, weight);
                    if let Some(&Some(t)) = sample.seconds.get(k) {
                        if (0.0..=300.).contains(&t) {
                            times[p].push(t);
                        }
                    }
                    if let Some(&Some(error)) = sample.errors.get(k) {
                        evaluated = true;
                        stats.evaluated += 1;
                        stats.mistakes += u32::from(error);
                        if sample.pressure.get(k) == Some(&true) {
                            model.pressure_moves += 1;
                            model.pressure_errors += u32::from(error);
                        }
                        if k > 0 && sample.errors[k - 1] == Some(true) {
                            model.after_error_moves += 1;
                            model.after_error_errors += u32::from(error);
                        }
                    }
                    if ply < 32 {
                        let key = crate::game::position_key(&pos);
                        let uci = UciMove::from_standard(mv).to_string();
                        if i >= split && ply < 16 && pos.legal_moves().len() > 1 {
                            model.tested += 1;
                            if let Some(options) = frozen.get(&key) {
                                model.known += 1;
                                let top = options.iter().max_by(|a, b| a.1.total_cmp(b.1));
                                model.hits += u32::from(top.is_some_and(|(m, _)| *m == uci));
                            }
                        }
                        *model.book.entry(key).or_default().entry(uci).or_default() += weight;
                    }
                }
                last = Some(mv.to());
                pos.play_unchecked(mv);
            }
            model.reports += u32::from(evaluated);
        }
        if rating_weight > 0. {
            model.rating = (rating_sum / rating_weight).round() as u32;
        }
        for (stats, mut t) in model.phases.iter_mut().zip(times) {
            t.sort_by(f32::total_cmp);
            if t.len() >= 5 {
                stats.median_seconds = Some(t[t.len() / 2]);
            }
        }
        model
    }
}

#[tauri::command]
#[specta::specta]
pub async fn build_player_profile(samples: Vec<ProfileSample>) -> Result<PlayerProfile, String> {
    tokio::task::spawn_blocking(move || PlayerProfile::fit(samples))
        .await
        .map_err(|e| e.to_string())
}

fn weighted_pick<'a>(
    choices: impl Iterator<Item = (&'a String, f32)>,
    rng: &mut impl Rng,
) -> Option<String> {
    // Weighted reservoir sampling, without depending on map iteration order.
    let mut weight = 0.;
    let mut chosen = None;
    for (uci, w) in choices {
        if w <= 0. || !w.is_finite() {
            continue;
        }
        weight += w;
        if rng.gen::<f32>() * weight < w {
            chosen = Some(uci.clone());
        }
    }
    chosen
}

impl PlayerProfile {
    pub fn recalled(&self, pos: &Chess) -> Option<String> {
        let options = self.book.get(&crate::game::position_key(pos))?;
        let mut rng = rand::thread_rng();
        // Keep variety at positions observed just once.
        let mass = options.values().sum::<f32>();
        if rng.gen::<f32>() > mass / (mass + 0.35) {
            return None;
        }
        weighted_pick(
            options
                .iter()
                .filter(|(m, _)| {
                    m.parse::<UciMove>()
                        .ok()
                        .is_some_and(|m| m.to_move(pos).is_ok())
                })
                .map(|(m, w)| (m, *w)),
            &mut rng,
        )
    }

    pub fn delay_ms(&self, pos: &Chess, ply: usize, left: Option<u64>) -> u64 {
        let typical = self.phases[phase(pos, ply)].median_seconds.unwrap_or(1.);
        let delay = (typical.clamp(0.25, 3.) * rand::thread_rng().gen_range(450.0..950.0)) as u64;
        left.map_or(delay, |ms| delay.min(ms / 45))
    }

    pub fn choose(
        &self,
        pos: &Chess,
        moves: &[String],
        candidates: &[(String, i32)],
        pressure: bool,
        after_error: bool,
    ) -> Option<(String, bool)> {
        let mut rng = rand::thread_rng();
        self.sample(pos, moves, candidates, pressure, after_error, &mut rng)
    }

    fn sample(
        &self,
        pos: &Chess,
        moves: &[String],
        candidates: &[(String, i32)],
        pressure: bool,
        after_error: bool,
        rng: &mut impl Rng,
    ) -> Option<(String, bool)> {
        let stats = &self.phases[phase(pos, moves.len())];
        let last = moves.last().and_then(|m| m.get(2..4)?.parse().ok());
        let rating = if self.rating == 0 {
            1200.
        } else {
            self.rating as f32
        };
        let strength = ((rating - 500.) / 1900.).clamp(0., 1.);
        // Shrink sparse context estimates toward the phase, and the phase toward a rating prior.
        let mut risk = (stats.mistakes as f32 + 80. * (0.17 - strength * 0.145))
            / (stats.evaluated as f32 + 80.);
        for (active, n, errors) in [
            (pressure, self.pressure_moves, self.pressure_errors),
            (after_error, self.after_error_moves, self.after_error_errors),
        ] {
            if active {
                risk = (errors as f32 + 60. * risk) / (n as f32 + 60.);
            }
        }
        let choices: Vec<_> = candidates
            .iter()
            .filter_map(|(uci, score)| {
                let mv = uci.parse::<UciMove>().ok()?.to_move(pos).ok()?;
                Some((uci, *score, mv))
            })
            .collect();
        let best = choices.iter().map(|(_, s, _)| *s).max()?;
        let lapse = rng.gen::<f32>() < risk.clamp(0.01, 0.45);
        let temperature = 14. + 54. * (1. - strength) + 75. * risk;
        let weights = choices.iter().map(|&(uci, score, mv)| {
            let loss = (best - score) as f32;
            let preference =
                (dot(&stats.weights, &features(pos, mv, last)) * 0.72).clamp(-2.5, 2.5);
            // On a lapse, prefer plausible inaccuracies to catastrophic losses.
            let quality = if lapse {
                -(loss - 160.).abs() / 85.
            } else {
                -loss / temperature
            };
            (uci, (preference + quality).exp())
        });
        let picked = weighted_pick(weights, rng)?;
        let mistake = choices
            .iter()
            .any(|(m, s, _)| **m == picked && best - s >= 100);
        Some((picked, mistake))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::{rngs::StdRng, SeedableRng};

    fn game(line: &str, white: bool) -> ProfileSample {
        ProfileSample {
            line: format!("{}\n{line}", shakmaty::fen::Fen::default()),
            white,
            rating: 1500,
            seconds: vec![2.; 8].into_iter().map(Some).collect(),
            errors: vec![Some(false), None, Some(true)],
            pressure: vec![false, false, true],
        }
    }

    #[test]
    fn chronological_test_is_frozen_and_repertoire_is_color_specific() {
        let mut games: Vec<_> = (0..8).map(|_| game("e2e4 e7e5 g1f3", true)).collect();
        games.extend((0..2).map(|_| game("d2d4 d7d5 c2c4", true)));
        let model = PlayerProfile::fit(games);
        assert_eq!(
            (model.test_games, model.tested, model.known, model.hits),
            (2, 4, 2, 0)
        );
        assert_eq!(model.phases[0].evaluated, 10);
        assert_eq!(model.phases[0].median_seconds, Some(2.));
        assert_eq!(
            model.book[&crate::game::position_key(&Chess::default())].len(),
            2
        );
        let black = PlayerProfile::fit(vec![game("e2e4 c7c5 g1f3", false)]);
        assert_eq!(black.phases[0].moves, 1);
        assert!(black.recalled(&Chess::default()).is_none());
    }

    #[test]
    fn transpositions_share_memory_and_corrupt_lines_are_discarded() {
        let model = PlayerProfile::fit(vec![
            game("g1f3 d7d5 d2d4 g8f6 c2c4", true),
            game("d2d4 g8f6 g1f3 d7d5 c2c4", true),
            game("a1a8", true),
        ]);
        assert_eq!(model.white_games, 2);
        assert_eq!(model.pressure_errors, 2);
        // Both lines share the start and the position before c4.
        assert_eq!(model.book.len(), 4);
        assert_eq!(model.phases[0].moves, 6);
        assert!(model.phases[0].weights.iter().all(|w| w.is_finite()));
    }

    #[test]
    fn learned_style_breaks_ties_but_cannot_play_an_illegal_move() {
        let model = PlayerProfile::fit((0..150).map(|_| game("g1f3", true)).collect());
        let mut rng = StdRng::seed_from_u64(7);
        let candidates = [
            ("a1a8".to_owned(), 500),
            ("g1f3".to_owned(), 30),
            ("e2e4".to_owned(), 30),
        ];
        let mut knights = 0;
        for _ in 0..200 {
            let (m, _) = model
                .sample(&Chess::default(), &[], &candidates, false, false, &mut rng)
                .unwrap();
            assert_ne!(m, "a1a8");
            knights += u32::from(m == "g1f3");
        }
        assert!(knights > 140);
    }

    #[cfg(target_os = "windows")]
    #[tokio::test]
    async fn bundled_engine_provides_playable_alternatives() {
        use crate::engine::{BaseEngine, GoMode};
        let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries/stockfish-x86_64-pc-windows-msvc.exe");
        if !path.exists() {
            return;
        }
        let mut engine = BaseEngine::spawn(path).await.unwrap();
        engine.init_uci().await.unwrap();
        engine.set_option("MultiPV", 10).await.unwrap();
        engine
            .set_position(&shakmaty::fen::Fen::default().to_string(), &[])
            .await
            .unwrap();
        engine.go(&GoMode::Depth(5)).await.unwrap();
        let mut choices = Vec::new();
        engine.read_bestmove(Some(&mut choices)).await.unwrap();
        assert_eq!(choices.len(), 10);
        let model = PlayerProfile::fit(vec![game("e2e4 e7e5", true)]);
        assert!(model
            .choose(&Chess::default(), &[], &choices, false, false)
            .is_some());
        engine.quit().await.unwrap();
    }
}
