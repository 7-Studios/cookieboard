//! A local imitation model. Only the account holder's decisions are observations.
//! Replaying a game also gives us the alternatives the player could have chosen.
use crate::engine::parse_fen_to_position;
use rand::Rng;
use serde::{Deserialize, Serialize};
use shakmaty::{uci::UciMove, Chess, Color, Move, Position, Role, Square};
use specta::Type;
use std::collections::BTreeMap;

/// What a move looks like to the model. See `features`.
const FEATURES: usize = 18;
type Weights = [f32; FEATURES];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SampleResult {
    Won,
    Drawn,
    Lost,
}

#[derive(Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSample {
    pub(crate) line: String,
    pub(crate) white: bool,
    pub(crate) result: SampleResult,
    /// The day of the game, as YYYY.MM.DD.
    pub(crate) date: String,
    rapid: bool,
    rating: u32,
    // One entry per own move. Missing evaluations never count as correct moves.
    errors: Vec<Option<bool>>,
    pub(crate) seconds: Vec<Option<f32>>,
    pressure: Vec<bool>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfilePhase {
    pub moves: u32,
    evaluated: u32,
    mistakes: u32,
    median_seconds: Option<f32>,
    weights: Weights,
}

/// `n` of `total`, counted in the player's games.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct Share {
    pub n: u32,
    pub total: u32,
}

impl Share {
    fn count(&mut self, hit: bool) {
        self.n += u32::from(hit);
        self.total += 1;
    }
}

/// Habits observed in the games. A move only counts where the player had a choice.
#[derive(Clone, Debug, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProfileStyle {
    captures: Share,
    checks: Share,
    pawn_moves: Share,
    /// Castled by move 12, in the games that lasted as long.
    castled: Share,
    /// Queens off the board by move 20, in the games that lasted as long.
    queens_off: Share,
    /// Won after being a piece up.
    converted: Share,
    /// Did not lose after being a piece down.
    saved: Share,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PlayerProfile {
    white_games: u32,
    black_games: u32,
    rapid_games: u32,
    blitz_games: u32,
    /// The rating of the time control with enough games, rapid first.
    rating: u32,
    rapid_rating: u32,
    blitz_rating: u32,
    reports: u32,
    phases: [ProfilePhase; 3],
    style: ProfileStyle,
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

/// Games of one time control needed to trust its rating alone.
const RATED_GAMES: u32 = 10;

fn value(role: Role) -> i32 {
    match role {
        Role::Pawn => 1,
        Role::Knight | Role::Bishop => 3,
        Role::Rook => 5,
        Role::Queen => 9,
        Role::King => 0,
    }
}

/// Material of the side to move minus the other's.
fn lead(pos: &Chess) -> i32 {
    let board = pos.board();
    Role::ALL
        .into_iter()
        .map(|role| {
            let own = (board.by_role(role) & board.by_color(pos.turn())).count() as i32;
            let all = board.by_role(role).count() as i32;
            value(role) * (2 * own - all)
        })
        .sum()
}

pub(crate) fn phase(pos: &Chess, ply: usize) -> usize {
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

/// Everything about a position that its moves share.
struct Scene {
    turn: Color,
    lead: i32,
    enemy_king: Option<Square>,
}

impl Scene {
    fn new(pos: &Chess) -> Self {
        Self {
            turn: pos.turn(),
            lead: lead(pos),
            enemy_king: pos.board().king_of(pos.turn().other()),
        }
    }

    fn features(&self, pos: &Chess, mv: Move, last: Option<Square>) -> Weights {
        let mut x = [0.; FEATURES];
        let flag = |on: bool| on as u8 as f32;
        let rank = |sq: Square| self.turn.relative_rank(sq.rank()) as i32;
        let (from, to, role) = (mv.from().unwrap_or(mv.to()), mv.to(), mv.role());
        let pawn = role == Role::Pawn;
        x[role as usize - 1] = 1.;
        x[6] = flag(mv.is_capture());
        let mut next = pos.clone();
        next.play_unchecked(mv);
        x[7] = flag(next.is_check());
        x[8] = flag(mv.is_castle());
        x[9] = flag(mv.is_capture() && Some(to) == last);
        x[10] = (rank(to) - rank(from)).signum() as f32;
        x[11] = flag((2..=5).contains(&(to.file() as i32)) && (2..=5).contains(&rank(to)));
        x[12] =
            flag(matches!(role, Role::Knight | Role::Bishop) && rank(from) == 0 && rank(to) > 0);
        let trade = mv
            .capture()
            .is_some_and(|taken| value(taken) == value(role));
        x[13] = flag(trade);
        x[14] = if trade { self.lead.signum() as f32 } else { 0. };
        if let Some(king) = self.enemy_king {
            let files = (king.file() as i32 - to.file() as i32).abs();
            x[15] = flag(!pawn && king.distance(to) <= 2);
            x[16] = flag(pawn && files <= 1 && rank(to) >= 3);
        }
        // A pawn stopped by another one closes the position.
        let ahead = to.offset(if self.turn.is_white() { 8 } else { -8 });
        x[17] = flag(
            pawn && ahead
                .and_then(|sq| next.board().piece_at(sq))
                .is_some_and(|p| p.role == Role::Pawn && p.color != self.turn),
        );
        x
    }
}

fn dot(a: &Weights, b: &Weights) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

impl ProfilePhase {
    // Online conditional logit. Compare the actual move with the softmax expectation
    // over legal alternatives. A forced capture provides no evidence of aggression.
    fn observe(
        &mut self,
        style: &mut ProfileStyle,
        pos: &Chess,
        chosen: Move,
        last: Option<Square>,
        weight: f32,
    ) {
        self.moves += 1;
        let legal = pos.legal_moves();
        if legal.len() <= 1 {
            return;
        }
        let scene = Scene::new(pos);
        let actual = scene.features(pos, chosen, last);
        let mut expected = [0.; FEATURES];
        let mut total = 0.;
        // Whether a capture or a check was possible, and whether it was forced.
        let mut options = [(false, true); 2];
        for mv in legal {
            let x = scene.features(pos, mv, last);
            for (option, on) in options.iter_mut().zip([x[6] > 0., x[7] > 0.]) {
                option.0 |= on;
                option.1 &= on;
            }
            let probability = dot(&self.weights, &x).clamp(-12., 12.).exp();
            total += probability;
            for (e, v) in expected.iter_mut().zip(x) {
                *e += probability * v;
            }
        }
        for (share, ((possible, forced), hit)) in [&mut style.captures, &mut style.checks]
            .into_iter()
            .zip(options.into_iter().zip([actual[6], actual[7]]))
        {
            if possible && !forced {
                share.count(hit > 0.);
            }
        }
        style.pawn_moves.count(chosen.role() == Role::Pawn);
        let step = weight * 0.12 / (1. + self.moves as f32 / 400.).sqrt();
        for ((w, v), e) in self.weights.iter_mut().zip(actual).zip(expected) {
            *w += step * (v - e / total - 0.015 * *w);
        }
    }
}

pub(crate) fn replay(line: &str) -> Option<(Chess, Vec<Move>)> {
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
    pub(crate) fn fit(samples: &[ProfileSample]) -> Self {
        let mut model = Self::default();
        let games: Vec<_> = samples
            .iter()
            .filter_map(|sample| {
                let (pos, moves) = replay(&sample.line)?;
                let side = Color::from_white(sample.white);
                (moves.len() > usize::from(pos.turn() != side)).then_some((sample, pos, moves))
            })
            .collect();
        let n = games.len();
        let split = n - held_out(n);
        let mut frozen = BTreeMap::new();
        let mut times: [Vec<f32>; 3] = Default::default();
        // Weighted sums for blitz and rapid: the two pools are not comparable.
        let mut ratings = [(0f32, 0f32); 2];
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
            if sample.rapid {
                model.rapid_games += 1;
            } else {
                model.blitz_games += 1;
            }
            if sample.rating > 0 {
                let pool = &mut ratings[usize::from(sample.rapid)];
                pool.0 += weight * sample.rating as f32;
                pool.1 += weight;
            }
            if i >= split {
                model.test_games += 1;
            }
            let mut last = None;
            let mut evaluated = false;
            let mut castled = false;
            // A lead must survive the reply, or every exchange would count as one.
            let (mut previous, mut up, mut down) = (0, false, false);
            let length = moves.len();
            for (ply, mv) in moves.into_iter().enumerate() {
                if pos.turn().is_white() == sample.white {
                    let k = ply / 2;
                    let p = phase(&pos, ply);
                    let stats = &mut model.phases[p];
                    stats.observe(&mut model.style, &pos, mv, last, weight);
                    castled |= mv.is_castle() && ply < 24;
                    let now = lead(&pos);
                    up |= now >= 3 && previous >= 3;
                    down |= now <= -3 && previous <= -3;
                    previous = now;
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
                if ply == 39 {
                    let off = pos.board().queens().is_empty();
                    model.style.queens_off.count(off);
                }
            }
            if length >= 24 {
                model.style.castled.count(castled);
            }
            if up {
                model
                    .style
                    .converted
                    .count(sample.result == SampleResult::Won);
            }
            if down {
                model.style.saved.count(sample.result != SampleResult::Lost);
            }
            model.reports += u32::from(evaluated);
        }
        let mean = |(sum, weight): (f32, f32)| {
            if weight > 0. {
                (sum / weight).round() as u32
            } else {
                0
            }
        };
        let [blitz, rapid] = ratings;
        (model.blitz_rating, model.rapid_rating) = (mean(blitz), mean(rapid));
        model.rating = if model.rapid_games >= RATED_GAMES && model.rapid_rating > 0 {
            model.rapid_rating
        } else if model.blitz_games >= RATED_GAMES && model.blitz_rating > 0 {
            model.blitz_rating
        } else {
            mean((blitz.0 + rapid.0, blitz.1 + rapid.1))
        };
        for (stats, mut t) in model.phases.iter_mut().zip(times) {
            t.sort_by(f32::total_cmp);
            if t.len() >= 5 {
                stats.median_seconds = Some(t[t.len() / 2]);
            }
        }
        model
    }
}

/// Recent games kept apart to test the predictions.
pub(crate) fn held_out(games: usize) -> usize {
    if games >= 10 {
        games / 5
    } else {
        0
    }
}

/// Builds the profile and, under `memory`, the positions of the same games for
/// `position_history`.
#[tauri::command]
#[specta::specta]
pub async fn build_player_profile(
    samples: Vec<ProfileSample>,
    memory: String,
    state: tauri::State<'_, crate::AppState>,
) -> Result<PlayerProfile, String> {
    let (profile, positions) = tokio::task::spawn_blocking(move || {
        let positions = crate::memory::PositionMemory::new(&samples);
        (PlayerProfile::fit(&samples), positions)
    })
    .await
    .map_err(|e| e.to_string())?;
    state.position_memories.insert(memory, positions);
    Ok(profile)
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
    /// The moves remembered in this position, and how much to rely on them (0 to 1):
    /// variety stays at positions observed just once.
    fn remembered(&self, pos: &Chess) -> Option<(Vec<(&String, f32)>, f32)> {
        let options = self.book.get(&crate::game::position_key(pos))?;
        let legal: Vec<_> = options
            .iter()
            .filter(|(m, _)| {
                m.parse::<UciMove>()
                    .ok()
                    .is_some_and(|m| m.to_move(pos).is_ok())
            })
            .map(|(m, w)| (m, *w))
            .collect();
        let mass = legal.iter().map(|(_, w)| w).sum::<f32>();
        (mass > 0.).then_some((legal, mass / (mass + 0.35)))
    }

    pub fn recalled(&self, pos: &Chess) -> Option<String> {
        let (moves, trust) = self.remembered(pos)?;
        let mut rng = rand::thread_rng();
        if rng.gen::<f32>() > trust {
            return None;
        }
        weighted_pick(moves.into_iter(), &mut rng)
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

    /// Chance of an error here. Sparse context estimates shrink toward the phase, and the
    /// phase toward what is usual at the rating.
    fn risk(&self, phase: usize, pressure: bool, after_error: bool) -> f32 {
        let stats = &self.phases[phase];
        let mut risk = (stats.mistakes as f32 + 80. * (0.17 - self.strength() * 0.145))
            / (stats.evaluated as f32 + 80.);
        for (active, n, errors) in [
            (pressure, self.pressure_moves, self.pressure_errors),
            (after_error, self.after_error_moves, self.after_error_errors),
        ] {
            if active {
                risk = (errors as f32 + 60. * risk) / (n as f32 + 60.);
            }
        }
        risk.clamp(0.01, 0.45)
    }

    fn strength(&self) -> f32 {
        let rating = if self.rating == 0 {
            1200.
        } else {
            self.rating as f32
        };
        ((rating - 500.) / 1900.).clamp(0., 1.)
    }

    /// How likely each engine candidate is, before normalizing. Style (`preference`) and
    /// strength (`quality`) are separate terms, so a habit never makes the player stronger.
    fn weigh<'a>(
        &self,
        pos: &Chess,
        moves: &[String],
        candidates: &'a [(String, i32)],
        risk: f32,
        lapse: bool,
        styled: bool,
    ) -> Vec<(&'a String, f32)> {
        let stats = &self.phases[phase(pos, moves.len())];
        let last = moves.last().and_then(|m| m.get(2..4)?.parse().ok());
        let choices: Vec<_> = candidates
            .iter()
            .filter_map(|(uci, score)| {
                let mv = uci.parse::<UciMove>().ok()?.to_move(pos).ok()?;
                Some((uci, *score, mv))
            })
            .collect();
        let Some(best) = choices.iter().map(|(_, s, _)| *s).max() else {
            return Vec::new();
        };
        let temperature = 14. + 54. * (1. - self.strength()) + 75. * risk;
        let scene = Scene::new(pos);
        choices
            .into_iter()
            .map(|(uci, score, mv)| {
                let loss = (best - score) as f32;
                let preference = if styled {
                    (dot(&stats.weights, &scene.features(pos, mv, last)) * 0.72).clamp(-2.5, 2.5)
                } else {
                    0.
                };
                // On a lapse, prefer plausible inaccuracies to catastrophic losses.
                let quality = if lapse {
                    -(loss - 160.).abs() / 85.
                } else {
                    -loss / temperature
                };
                (uci, (preference + quality).exp())
            })
            .collect()
    }

    /// The chance of each move, as `recalled` and `choose` would play it. Without `personal`
    /// only the rating counts: no repertoire and no style.
    pub(crate) fn chances(
        &self,
        pos: &Chess,
        moves: &[String],
        candidates: &[(String, i32)],
        personal: bool,
    ) -> BTreeMap<String, f32> {
        let mut out = BTreeMap::new();
        let mut add = |rows: Vec<(&String, f32)>, share: f32| {
            let total: f32 = rows.iter().map(|(_, w)| w).sum();
            if total > 0. {
                for (uci, w) in rows {
                    *out.entry(uci.clone()).or_default() += share * w / total;
                }
            }
        };
        let mut rest = 1.;
        if let Some((known, trust)) = self.remembered(pos).filter(|_| personal) {
            add(known, trust);
            rest -= trust;
        }
        let blank = Self {
            rating: self.rating,
            ..Self::default()
        };
        let model = if personal { self } else { &blank };
        let risk = model.risk(phase(pos, moves.len()), false, false);
        for (lapse, share) in [(false, 1. - risk), (true, risk)] {
            let rows = model.weigh(pos, moves, candidates, risk, lapse, personal);
            add(rows, rest * share);
        }
        out
    }

    /// The most frequent move of the repertoire in this position.
    pub(crate) fn favourite(&self, pos: &Chess) -> Option<&String> {
        let (moves, _) = self.remembered(pos)?;
        moves
            .into_iter()
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(uci, _)| uci)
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
        let risk = self.risk(phase(pos, moves.len()), pressure, after_error);
        let lapse = rng.gen::<f32>() < risk;
        let weights = self.weigh(pos, moves, candidates, risk, lapse, true);
        let best = candidates
            .iter()
            .filter(|(uci, _)| weights.iter().any(|(m, _)| *m == uci))
            .map(|(_, s)| *s)
            .max()?;
        let picked = weighted_pick(weights.into_iter(), rng)?;
        let mistake = candidates
            .iter()
            .any(|(m, s)| *m == picked && best - s >= 100);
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
            result: SampleResult::Won,
            date: "2026.12.01".into(),
            rapid: true,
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
        let model = PlayerProfile::fit(&games);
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
        let black = PlayerProfile::fit(&[game("e2e4 c7c5 g1f3", false)]);
        assert_eq!(black.phases[0].moves, 1);
        assert!(black.recalled(&Chess::default()).is_none());
    }

    #[test]
    fn transpositions_share_memory_and_corrupt_lines_are_discarded() {
        let model = PlayerProfile::fit(&[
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
        let model = PlayerProfile::fit(&vec![game("g1f3", true); 150]);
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
        let model = PlayerProfile::fit(&[game("e2e4 e7e5", true)]);
        assert!(model
            .choose(&Chess::default(), &[], &choices, false, false)
            .is_some());
        engine.quit().await.unwrap();
    }

    #[test]
    fn ratings_of_different_time_controls_do_not_mix() {
        let mut games = vec![game("e2e4 e7e5", true); 12];
        for g in games.iter_mut().take(2) {
            g.rapid = false;
            g.rating = 900;
        }
        let model = PlayerProfile::fit(&games);
        assert_eq!((model.rapid_games, model.blitz_games), (10, 2));
        assert_eq!((model.rapid_rating, model.blitz_rating), (1500, 900));
        assert_eq!(model.rating, 1500);
    }

    #[test]
    fn habits_only_count_where_there_was_a_choice() {
        // White can capture at moves 2, 4 and 5 and never does; it castles at move 5.
        let mut line = String::from("e2e4 d7d5 g1f3 d5e4 f3g5 g8f6 f1c4 e7e6 e1g1");
        let model = PlayerProfile::fit(&[game(&line, true)]);
        assert_eq!(model.style.castled.total, 0);
        assert_eq!(model.style.captures, Share { n: 0, total: 3 });
        for _ in 0..4 {
            line += " b8c6 b1c3 c6b8 c3b1";
        }
        let model = PlayerProfile::fit(&[game(&line, true)]);
        assert_eq!(model.style.castled, Share { n: 1, total: 1 });
    }

    #[test]
    fn chances_add_up_and_the_rating_model_knows_no_repertoire() {
        let model = PlayerProfile::fit(&vec![game("g1f3 d7d5", true); 20]);
        let candidates = [("e2e4".to_owned(), 30), ("g1f3".to_owned(), 25)];
        let own = model.chances(&Chess::default(), &[], &candidates, true);
        let plain = model.chances(&Chess::default(), &[], &candidates, false);
        assert!((own.values().sum::<f32>() - 1.).abs() < 1e-4);
        assert!((plain.values().sum::<f32>() - 1.).abs() < 1e-4);
        assert!(own["g1f3"] > 0.9 && plain["g1f3"] < 0.5);
        assert_eq!(model.favourite(&Chess::default()).unwrap(), "g1f3");
    }
}
