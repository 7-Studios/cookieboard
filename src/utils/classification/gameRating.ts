/**
 * Estimated "Game Rating": the rating a player's moves in this one game looked
 * like, in the spirit of chess.com's Game Review (whose formula is not public):
 *
 * 1. EXPECTED_ACCURACY gives the typical game accuracy (see gameAccuracy) at each
 *    rating.
 * 2. With the player's rating from the PGN, the estimate starts there, moves by
 *    POINTS_PER_ACCURACY for every accuracy point above or below that (capped at
 *    ±MAX_SWING), and the result adds or removes RESULT_BONUS: chess.com spreads
 *    the winner and the loser further apart than their accuracies alone explain.
 *    Short games are not damped (chess.com moved a 9-move game by -412).
 * 3. Without a rating, the accuracy is read back through the same table.
 * 4. The result is clamped to [MIN_RATING, MAX_RATING] and rounded to 10.
 *
 * Fitted (least squares) on three games chess.com rated, 6 players:
 * luk7otemido 588 -> 1300, aichessalt 503 -> 800 (50 moves);
 * luk7otemido 889 -> 1000, yoyo9761321 712 -> 300 (9 moves);
 * GalinhaPulaPula 268 -> 1000, MISTERSAFSA 254 -> 450 (32 moves).
 * RMS error 30 (140 without the result term); leaving any one game out of the fit
 * still predicts it within about 110.
 */

export const MIN_RATING = 100;
export const MAX_RATING = 3200;

/** [rating, typical accuracy] anchors; increasing in both columns. */
export const EXPECTED_ACCURACY: readonly (readonly [number, number])[] = [
    [100, 67],
    [400, 70],
    [800, 72],
    [1200, 75],
    [1600, 78],
    [2000, 82],
    [2400, 86],
    [2800, 90],
    [3200, 93],
];

/** Rating points per accuracy point away from the expected accuracy. */
export const POINTS_PER_ACCURACY = 22;
/** Added for a win, removed for a loss (draws: 0). */
export const RESULT_BONUS = 150;
/** Largest move away from the PGN rating that one game can justify. */
export const MAX_SWING = 800;
/** Below this many moves there is too little to estimate from. */
export const MIN_MOVES = 5;

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

function interpolate(
    table: readonly (readonly [number, number])[],
    x: number,
    from: 0 | 1,
): number {
    const to = from === 0 ? 1 : 0;
    if (x <= table[0][from]) return table[0][to];
    for (let i = 1; i < table.length; i++) {
        const [a0, b0] = [table[i - 1][from], table[i - 1][to]];
        const [a1, b1] = [table[i][from], table[i][to]];
        if (x <= a1) return b0 + ((x - a0) / (a1 - a0)) * (b1 - b0);
    }
    return table[table.length - 1][to];
}

/** Typical accuracy at a rating. */
export function expectedAccuracy(rating: number): number {
    return interpolate(EXPECTED_ACCURACY, rating, 0);
}

/** Rating whose typical accuracy this is (used when the PGN has no rating). */
export function ratingFromAccuracy(accuracy: number): number {
    return interpolate(EXPECTED_ACCURACY, accuracy, 1);
}

/**
 * Estimated game rating, or null when the player made fewer than MIN_MOVES
 * moves. `rating` is the player's rating from the PGN, if any.
 */
export function estimateGameRating(params: {
    accuracy: number;
    moves: number;
    rating?: number | null;
    /** The player's result, when the game finished. */
    result?: "win" | "loss" | "draw" | null;
}): number | null {
    if (params.moves < MIN_MOVES) return null;
    let estimate: number;
    if (params.rating && params.rating > 0) {
        const swing = (params.accuracy - expectedAccuracy(params.rating)) * POINTS_PER_ACCURACY;
        estimate = params.rating + clamp(swing, -MAX_SWING, MAX_SWING);
    } else {
        estimate = ratingFromAccuracy(params.accuracy);
    }
    if (params.result === "win") estimate += RESULT_BONUS;
    else if (params.result === "loss") estimate -= RESULT_BONUS;
    return Math.round(clamp(estimate, MIN_RATING, MAX_RATING) / 10) * 10;
}
