/**
 * Fallback Game Rating (the main one is the likelihood model in gameRatingModel.ts,
 * used when a side has enough informative moves).
 *
 * Estimated "Game Rating": the rating a player's moves in this one game looked
 * like, in the spirit of chess.com's Game Review, which only says it compares the
 * quality of the moves with what is expected at the player's rating (formula not
 * public). So the estimate uses move quality only, not the result:
 *
 * 1. The quality measure is the player's average win% loss per move (the same
 *    "loss" the classification uses). TYPICAL_LOSS gives the usual value at each
 *    rating.
 * 2. With the player's rating from the PGN, the estimate starts there and moves by
 *    POINTS_PER_LOSS for every win% point per move below or above that, capped at
 *    ±MAX_SWING. Short games are not damped (chess.com moved a 9-move game by -412).
 * 3. Without a rating, the average loss is read back through the same table.
 * 4. The result is clamped to [MIN_RATING, MAX_RATING] and rounded to 10.
 *
 * Fitted (least squares) on four games chess.com rated, 8 players:
 * luk7otemido 588 -> 1300, aichessalt 503 -> 800 (50 moves);
 * luk7otemido 889 -> 1000, yoyo9761321 712 -> 300 (9 moves);
 * GalinhaPulaPula 268 -> 1000, MISTERSAFSA 254 -> 450 (32 moves);
 * Evyy007 579 -> 100, luk7otemido 761 -> 500 (39 moves; the winner below his rating).
 * RMS error 129, leave-one-game-out about 160: as good out of sample as accuracy
 * plus a win/loss bonus (161), without a result term. All references are rated
 * 250-900, where the typical loss came out flat (about 5.6); the values above 900
 * are an extrapolation (stronger players lose less per move).
 */

export const MIN_RATING = 100;
export const MAX_RATING = 3200;

/** [rating, typical average win% loss per move]; ratings up, losses down. */
export const TYPICAL_LOSS: readonly (readonly [number, number])[] = [
    [100, 5.8],
    [400, 5.7],
    [900, 5.5],
    [1200, 4.6],
    [1600, 3.6],
    [2000, 2.7],
    [2400, 1.9],
    [2800, 1.3],
    [3200, 0.9],
];

/** Rating points per win% point of average loss below or above the typical one. */
export const POINTS_PER_LOSS = 125;
/** Largest move away from the PGN rating that one game can justify. */
export const MAX_SWING = 800;
/** Below this many moves there is too little to estimate from. */
export const MIN_MOVES = 5;

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Typical average win% loss per move at a rating. */
export function typicalLoss(rating: number): number {
    const t = TYPICAL_LOSS;
    if (rating <= t[0][0]) return t[0][1];
    for (let i = 1; i < t.length; i++) {
        if (rating <= t[i][0]) {
            const [r0, l0] = t[i - 1];
            const [r1, l1] = t[i];
            return l0 + ((rating - r0) / (r1 - r0)) * (l1 - l0);
        }
    }
    return t[t.length - 1][1];
}

/** Rating whose typical average loss this is (used when the PGN has no rating). */
export function ratingFromLoss(meanLoss: number): number {
    const t = TYPICAL_LOSS;
    if (meanLoss >= t[0][1]) return t[0][0];
    for (let i = 1; i < t.length; i++) {
        if (meanLoss >= t[i][1]) {
            const [r0, l0] = t[i - 1];
            const [r1, l1] = t[i];
            return r0 + ((l0 - meanLoss) / (l0 - l1)) * (r1 - r0);
        }
    }
    return t[t.length - 1][0];
}

/** Average win% loss per move over one side's analysed moves. */
export function averageLoss(losses: (number | null)[]): number | null {
    const xs = losses.filter((l): l is number => l !== null);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/**
 * Estimated game rating, or null when the player made fewer than MIN_MOVES
 * moves. `rating` is the player's rating from the PGN, if any.
 */
export function estimateGameRating(params: {
    meanLoss: number;
    moves: number;
    rating?: number | null;
}): number | null {
    if (params.moves < MIN_MOVES) return null;
    let estimate: number;
    if (params.rating && params.rating > 0) {
        const swing = (typicalLoss(params.rating) - params.meanLoss) * POINTS_PER_LOSS;
        estimate = params.rating + clamp(swing, -MAX_SWING, MAX_SWING);
    } else {
        estimate = ratingFromLoss(params.meanLoss);
    }
    return Math.round(clamp(estimate, MIN_RATING, MAX_RATING) / 10) * 10;
}
