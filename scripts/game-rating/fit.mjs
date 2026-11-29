// Game Rating calibration, step 3: fit how the win% loss of a move depends on the
// player's rating, and check the estimate on held-out games.
//
//   node scripts/game-rating/fit.mjs <analysis.jsonl> [src/utils/classification/gameRatingParams.ts]
//
// Each informative move (see informative() below; the app uses the same rules in
// src/utils/classification/gameRating.ts) falls in one of the LOSS_BINS. The
// probability of each bin given the rating R is a multinomial logit with a
// quadratic in x = (R - 1500) / 500 per bin (bin 0 is the reference). Fitted by
// maximum likelihood on 80% of the games; the other 20% (by game id) are only
// used to check the rating estimate (maximum likelihood, no prior) against the
// players' real ratings.
import fs from "node:fs";
import { createHash } from "node:crypto";

const [file, paramsOut] = process.argv.slice(2);

// --- shared rules (keep in sync with gameRating.ts) ---
export const LOSS_BINS = [0.5, 2, 5, 10, 20, 35]; // upper edges; last bin is open
export const OPENING_PLIES = 8;
export const DECIDED_CP = Number(process.env.DECIDED_CP ?? 500);
export const FORCED_GAP = 30;
const winFromCp = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
const win = (s) => (s.type === "mate" ? (s.value > 0 ? 100 : 0) : winFromCp(s.value));
const bin = (loss) => {
  const i = LOSS_BINS.findIndex((edge) => loss < edge);
  return i === -1 ? LOSS_BINS.length : i;
};
/** Bins of the informative moves of one side; scores are from the side to move. */
function moveBins(g, color) {
  const out = [];
  for (let i = color === "white" ? 0 : 1; i < g.moves.length; i += 2) {
    if (i < OPENING_PLIES || g.legal[i] <= 1) continue;
    const [best, second] = g.scores[i] ?? [];
    if (!best || best.type === "mate" || Math.abs(best.value) > DECIDED_CP) continue;
    const winBefore = win(best);
    if (second && winBefore - win(second) >= FORCED_GAP) continue;
    const next = g.scores[i + 1];
    let winAfter;
    if (next === null) winAfter = g.legal[i + 1] === 0 && isMate(g, i + 1) ? 100 : 50;
    else if (!next[0]) continue;
    else winAfter = 100 - win(next[0]);
    out.push(bin(Math.max(0, winBefore - winAfter)));
  }
  return out;
}
// A position without legal moves: checkmate if the analysis before it saw mate in 1.
const isMate = (g, i) => g.scores[i - 1]?.[0]?.type === "mate" && g.scores[i - 1][0].value === 1;

// Ratings are put on the Lichess blitz scale (the app converts other pools with the
// same ChessGoals table, src/utils/classification/ratingScales.ts).
const RAPID_TO_BLITZ = [
  [1290, 1090],
  [1360, 1160],
  [1425, 1225],
  [1490, 1290],
  [1555, 1360],
  [1615, 1425],
  [1680, 1490],
  [1740, 1555],
  [1795, 1620],
  [1850, 1685],
  [1905, 1755],
  [1960, 1820],
  [2015, 1885],
  [2065, 1950],
  [2165, 2080],
  [2260, 2210],
];
function rapidToBlitz(r) {
  const t = RAPID_TO_BLITZ;
  let i = 1;
  while (i < t.length - 1 && r > t[i][0]) i++;
  const [a, b] = [t[i - 1], t[i]];
  return a[1] + ((r - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
}

// --- data ---
const games = fs
  .readFileSync(file, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const isValidation = (id) => createHash("sha1").update(id).digest()[0] % 5 === 0;
const samples = []; // { rating, bins, validation }
for (const g of games) {
  for (const color of ["white", "black"]) {
    const raw = color === "white" ? g.whiteElo : g.blackElo;
    if (raw < 400 || raw >= 2600) continue;
    const rating = Math.round(g.speed === "rapid" ? rapidToBlitz(raw) : raw);
    samples.push({ rating, bins: moveBins(g, color), validation: isValidation(g.id) });
  }
}
const train = samples.filter((s) => !s.validation);
const valid = samples.filter((s) => s.validation && s.bins.length >= 5);
const K = LOSS_BINS.length + 1;
const X = (r) => (r - 1500) / 500;

// --- model ---
// theta[k] = [a, b, c] for k = 1..K-1; bin 0 has logit 0.
function probs(theta, r) {
  const x = X(r);
  const logits = [0, ...theta.map(([a, b, c]) => a + b * x + c * x * x)];
  const m = Math.max(...logits);
  const e = logits.map((l) => Math.exp(l - m));
  const s = e.reduce((p, q) => p + q, 0);
  return e.map((v) => v / s);
}
// Counts per (rating, bin), so the fit is cheap.
const table = new Map();
for (const s of train)
  for (const b of s.bins) {
    const key = `${s.rating}`;
    if (!table.has(key)) table.set(key, new Array(K).fill(0));
    table.get(key)[b]++;
  }
const rows = [...table].map(([r, counts]) => ({
  r: Number(r),
  counts,
  n: counts.reduce((a, b) => a + b, 0),
}));
const totalMoves = rows.reduce((a, r) => a + r.n, 0);

function logLik(theta) {
  let ll = 0;
  for (const { r, counts } of rows) {
    const p = probs(theta, r);
    counts.forEach((c, k) => (ll += c ? c * Math.log(p[k]) : 0));
  }
  return ll;
}
function gradient(theta) {
  const g = theta.map(() => [0, 0, 0]);
  for (const { r, counts, n } of rows) {
    const p = probs(theta, r);
    const x = X(r);
    for (let k = 1; k < K; k++) {
      const d = counts[k] - n * p[k];
      g[k - 1][0] += d;
      g[k - 1][1] += d * x;
      g[k - 1][2] += d * x * x;
    }
  }
  return g;
}
// Plain gradient ascent with Adam steps (18 parameters, smooth concave problem).
let theta = Array.from({ length: K - 1 }, () => [0, 0, 0]);
const m = theta.map(() => [0, 0, 0]);
const v = theta.map(() => [0, 0, 0]);
for (let t = 1; t <= 6000; t++) {
  const g = gradient(theta);
  theta = theta.map((row, k) =>
    row.map((w, j) => {
      const gi = g[k][j] / totalMoves;
      m[k][j] = 0.9 * m[k][j] + 0.1 * gi;
      v[k][j] = 0.999 * v[k][j] + 0.001 * gi * gi;
      const mh = m[k][j] / (1 - 0.9 ** t);
      const vh = v[k][j] / (1 - 0.999 ** t);
      return w + (0.02 * mh) / (Math.sqrt(vh) + 1e-9);
    }),
  );
}
console.log(
  `train: ${train.length} players, ${totalMoves} moves; log-lik/move ${(logLik(theta) / totalMoves).toFixed(4)}`,
);

// --- fit check per band: observed vs model bin frequencies ---
console.log("band  n_moves  observed% (bins)  |  model%");
for (let band = 400; band < 2600; band += 200) {
  const sel = rows.filter((r) => r.r >= band && r.r < band + 200);
  const obs = new Array(K).fill(0);
  let n = 0;
  const mod = new Array(K).fill(0);
  for (const r of sel) {
    r.counts.forEach((c, k) => (obs[k] += c));
    n += r.n;
    probs(theta, r.r).forEach((p, k) => (mod[k] += p * r.n));
  }
  const f = (a) => a.map((c) => ((100 * c) / Math.max(n, 1)).toFixed(0).padStart(3)).join(" ");
  console.log(`${band}  ${String(n).padStart(6)}  ${f(obs)}  |  ${f(mod)}`);
}

// --- rating estimate: maximum likelihood over R, sd from the curvature ---
export function estimate(theta, bins, prior) {
  const ll = (r) => {
    const p = probs(theta, r);
    let s = bins.reduce((a, b) => a + Math.log(p[b]), 0);
    if (prior) s -= (r - prior.mean) ** 2 / (2 * prior.sd ** 2);
    return s;
  };
  let best = 400;
  let bv = -Infinity;
  for (let r = 400; r <= 3000; r += 5) {
    const v = ll(r);
    if (v > bv) [bv, best] = [v, r];
  }
  const h = 20;
  const curv = -(ll(best + h) - 2 * ll(best) + ll(best - h)) / h ** 2;
  return { rating: best, sd: curv > 0 ? 1 / Math.sqrt(curv) : Infinity };
}
let abs = 0;
let cover = 0;
const byBand = new Map();
for (const s of valid) {
  const e = estimate(theta, s.bins, null);
  const err = e.rating - s.rating;
  abs += Math.abs(err);
  if (Math.abs(err) <= e.sd) cover++;
  const band = Math.floor(s.rating / 300) * 300;
  if (!byBand.has(band)) byBand.set(band, []);
  byBand.get(band).push(err);
}
console.log(
  `validation (no prior): ${valid.length} players, MAE ${Math.round(abs / valid.length)}, within ±1 sd ${Math.round((100 * cover) / valid.length)}%`,
);
for (const [band, errs] of [...byBand].sort((a, b) => a[0] - b[0])) {
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
  const mae = errs.reduce((a, b) => a + Math.abs(b), 0) / errs.length;
  console.log(
    `  ${band}-${band + 299}: n ${errs.length}, bias ${Math.round(mean)}, MAE ${Math.round(mae)}`,
  );
}
const params = { lossBins: LOSS_BINS, theta: theta.map((r) => r.map((w) => Number(w.toFixed(4)))) };
console.log(JSON.stringify(params));
if (paramsOut) {
  const header = `// Generated by scripts/game-rating/fit.mjs from ${train.length} Lichess players
// (${totalMoves} informative moves). Do not edit by hand.
`;
  fs.writeFileSync(
    paramsOut,
    `${header}export const GAME_RATING_PARAMS = ${JSON.stringify(params, null, 4)} as const;
`,
  );
}
