/**
 * Estimated "Game Rating": the rating a player's moves in this one game looked
 * like, in the spirit of chess.com's Game Review. chess.com's formula is not
 * public, so this is a conservative heuristic:
 *
 * 1. EXPECTED_ACCURACY gives the typical Lichess-style accuracy at each rating.
 *    That accuracy runs high even at club level (≈78% around 600), so mapping
 *    accuracy straight to rating overshot (81.6% at 608 came out ≈ 1440).
 * 2. With the player's rating from the PGN, the estimate starts there and moves by
 *    POINTS_PER_ACCURACY for every accuracy point above or below what that rating
 *    usually plays, capped at ±MAX_SWING and shrunk in short games.
 * 3. Without a rating, the accuracy is read back through the same table.
 * 4. The result is clamped to [MIN_RATING, MAX_RATING] and rounded to 10.
 *
 * Calibrated on a game chess.com rated: luk7otemido (588, 96.3%) got 1300 and
 * aichessalt (503, 86.6%) got 800, i.e. roughly 28-37 rating points per accuracy
 * point and swings well beyond 400 in one game.
 */

export const MIN_RATING = 100;
export const MAX_RATING = 3200;

/** [rating, typical accuracy] anchors; increasing in both columns. */
export const EXPECTED_ACCURACY: readonly (readonly [number, number])[] = [
    [100, 70],
    [400, 75.5],
    [800, 79],
    [1200, 82],
    [1600, 85],
    [2000, 88],
    [2400, 91],
    [2800, 94],
    [3200, 96.5],
];

/** Rating points per accuracy point away from the expected accuracy. */
export const POINTS_PER_ACCURACY = 33;
/** Largest move away from the PGN rating that one game can justify. */
export const MAX_SWING = 800;
/** Games shorter than this (moves by the player) move the estimate less. */
const FULL_GAME_MOVES = 25;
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
}): number | null {
    if (params.moves < MIN_MOVES) return null;
    let estimate: number;
    if (params.rating && params.rating > 0) {
        const length = clamp(params.moves / FULL_GAME_MOVES, 0, 1);
        const swing =
            (params.accuracy - expectedAccuracy(params.rating)) * POINTS_PER_ACCURACY * length;
        estimate = params.rating + clamp(swing, -MAX_SWING, MAX_SWING);
    } else {
        estimate = ratingFromAccuracy(params.accuracy);
    }
    return Math.round(clamp(estimate, MIN_RATING, MAX_RATING) / 10) * 10;
}
