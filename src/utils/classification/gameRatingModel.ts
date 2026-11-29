/**
 * Likelihood Game Rating: the rating R under which the player's moves were most
 * likely, from a model of how much win% players of each rating lose per move.
 *
 * - Only informative moves count (see `informativeLossBins`): no book or opening
 *   moves, no only/forced moves, no positions already decided.
 * - Each move's loss falls in one of LOSS_BINS. P(bin | R) is a multinomial logit
 *   with a quadratic in x = (R - 1500) / 500 per bin, fitted by maximum likelihood
 *   on Lichess blitz/rapid games (scripts/game-rating/, Lichess database, CC0).
 * - The estimate maximises the summed log-likelihood, with a soft Gaussian prior
 *   on the player's PGN rating when there is one. The ± is one standard deviation
 *   from the curvature of the log-posterior at its peak.
 *
 * The model works on the Lichess blitz scale; the PGN rating is converted to it
 * and the result back to the game's own pool (see ratingScales).
 */
import { Chess } from "chessops/chess";
import { parseFen } from "chessops/fen";
import type { ScoreValue } from "@/bindings";
import { winPercent } from "./classify";
import { GAME_RATING_PARAMS } from "./gameRatingParams";
import { fromModelScale, type RatingPool, toModelScale } from "./ratingScales";
import type { ClassifiedMove } from "./types";

/** Rules shared with scripts/game-rating/fit.mjs (keep them in sync). */
export const OPENING_PLIES = 8;
export const DECIDED_CP = 500;
export const FORCED_GAP = 30;
/**
 * Fewer informative moves than this give no likelihood estimate (fallback model):
 * with a PGN rating the prior keeps a few moves meaningful (the ± stays wide).
 */
export const MIN_INFORMATIVE_WITH_RATING = 3;
export const MIN_INFORMATIVE_WITHOUT_RATING = 8;
/**
 * Spread of the prior around the PGN rating (model scale). Chosen, not fitted: one
 * game's moves are too few to measure how far a single game strays from a
 * player's rating; 350 lets a clear game move the estimate by several hundred.
 */
export const PRIOR_SD = 350;
/** Search range on the model scale (Lichess blitz). */
export const RATING_RANGE = [400, 3000] as const;

export interface LikelihoodEstimate {
    rating: number;
    /** One standard deviation (rating points). */
    sd: number;
    /** Informative moves used. */
    moves: number;
}

export function lossBin(loss: number, bins: readonly number[] = GAME_RATING_PARAMS.lossBins) {
    const i = bins.findIndex((edge) => loss < edge);
    return i === -1 ? bins.length : i;
}

/** P(bin | rating) under the fitted model. */
export function binProbabilities(rating: number, theta = GAME_RATING_PARAMS.theta): number[] {
    const x = (rating - 1500) / 500;
    const logits = [0, ...theta.map(([a, b, c]) => a + b * x + c * x * x)];
    const m = Math.max(...logits);
    const e = logits.map((l) => Math.exp(l - m));
    const s = e.reduce((p, q) => p + q, 0);
    return e.map((v) => v / s);
}

interface PositionLines {
    best: { score: { value: ScoreValue } }[];
}

/**
 * Loss bins of one side's informative moves. `analysis[i]` holds the engine lines
 * (white's point of view) for the position before move i; `classified[i]` the move.
 */
export function informativeLossBins(
    classified: Pick<
        ClassifiedMove,
        "color" | "classification" | "fenBefore" | "winBefore" | "loss"
    >[],
    analysis: PositionLines[],
    color: "white" | "black",
): number[] {
    const bins: number[] = [];
    classified.forEach((m, i) => {
        if (m.color !== color || i < OPENING_PLIES || m.classification === "book") return;
        if (m.loss === null || m.winBefore === null) return;
        const lines = analysis[i]?.best ?? [];
        const best = lines[0]?.score.value;
        if (!best || best.type === "mate" || Math.abs(best.value) > DECIDED_CP) return;
        const second = lines[1]?.score.value;
        if (second && m.winBefore - winPercent(second, color) >= FORCED_GAP) return;
        if (legalMoves(m.fenBefore) <= 1) return;
        bins.push(lossBin(m.loss));
    });
    return bins;
}

function legalMoves(fen: string): number {
    const setup = parseFen(fen);
    if (setup.isErr) return 0;
    const pos = Chess.fromSetup(setup.value);
    if (pos.isErr) return 0;
    return [...pos.value.allDests().values()].reduce((n, d) => n + d.size(), 0);
}

/**
 * Maximum-likelihood (or maximum-posterior with a PGN rating) estimate, on the
 * scale of `pool` (the game's rating pool).
 */
export function likelihoodGameRating(
    bins: number[],
    pgnRating?: number | null,
    pool: RatingPool = "lichess-blitz",
): LikelihoodEstimate | null {
    const prior = pgnRating && pgnRating > 0 ? toModelScale(pgnRating, pool) : null;
    const min = prior === null ? MIN_INFORMATIVE_WITHOUT_RATING : MIN_INFORMATIVE_WITH_RATING;
    if (bins.length < min) return null;
    const logPost = (r: number) => {
        const p = binProbabilities(r);
        let s = 0;
        for (const b of bins) s += Math.log(p[b]);
        if (prior !== null) s -= (r - prior) ** 2 / (2 * PRIOR_SD ** 2);
        return s;
    };
    let best: number = RATING_RANGE[0];
    let bestValue = -Infinity;
    for (let r = RATING_RANGE[0]; r <= RATING_RANGE[1]; r += 5) {
        const v = logPost(r);
        if (v > bestValue) [bestValue, best] = [v, r];
    }
    const h = 20;
    const curvature = -(logPost(best + h) - 2 * logPost(best) + logPost(best - h)) / h ** 2;
    const sd = curvature > 0 ? 1 / Math.sqrt(curvature) : PRIOR_SD;
    // Back on the pool's scale; the ± is half the converted ±1 sd interval.
    const round = (x: number) => Math.round(x / 10) * 10;
    const rating = Math.max(0, fromModelScale(best, pool));
    const low = Math.max(0, fromModelScale(best - sd, pool));
    const high = fromModelScale(best + sd, pool);
    return { rating: round(rating), sd: round((high - low) / 2), moves: bins.length };
}
