/**
 * Estimated "Game Rating": the rating a player's moves in this one game looked
 * like, in the spirit of chess.com's Game Review. chess.com's formula is not
 * public, so this is a heuristic:
 *
 * 1. Accuracy (Lichess-style, 0–100) maps to a rating through the monotonic
 *    piecewise-linear table below. The anchors were picked so typical club
 *    results land where players expect (≈70% ≈ 1200, ≈85% ≈ 2000, ≈95% ≈ 2700).
 * 2. When the PGN has the player's real rating, the estimate is pulled toward it
 *    (RATING_WEIGHT), since one game says little on its own. Short games lean on
 *    it more.
 * 3. The result is clamped to [MIN_RATING, MAX_RATING] and rounded to 10.
 */

export const MIN_RATING = 100;
export const MAX_RATING = 3200;

/** [accuracy, rating] anchors; must be increasing in both columns. */
export const ACCURACY_TO_RATING: readonly (readonly [number, number])[] = [
    [0, 100],
    [40, 250],
    [50, 450],
    [60, 800],
    [70, 1200],
    [80, 1700],
    [85, 2000],
    [90, 2350],
    [95, 2700],
    [98, 3000],
    [100, 3200],
];

/** Weight of the PGN rating once the player made at least FULL_GAME_MOVES moves. */
export const RATING_WEIGHT = 0.3;
const FULL_GAME_MOVES = 25;
/** Below this many moves there is too little to estimate from. */
export const MIN_MOVES = 5;

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Rating for an accuracy, interpolated in ACCURACY_TO_RATING. */
export function ratingFromAccuracy(accuracy: number): number {
    const a = clamp(accuracy, 0, 100);
    for (let i = 1; i < ACCURACY_TO_RATING.length; i++) {
        const [a1, r1] = ACCURACY_TO_RATING[i];
        if (a <= a1) {
            const [a0, r0] = ACCURACY_TO_RATING[i - 1];
            return r0 + ((a - a0) / (a1 - a0)) * (r1 - r0);
        }
    }
    return MAX_RATING;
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
    let estimate = ratingFromAccuracy(params.accuracy);
    if (params.rating && params.rating > 0) {
        // Fewer moves: less evidence, more weight on the known rating (up to 0.6).
        const shortness = clamp((FULL_GAME_MOVES - params.moves) / FULL_GAME_MOVES, 0, 1);
        const weight = RATING_WEIGHT + (0.6 - RATING_WEIGHT) * shortness;
        estimate = estimate * (1 - weight) + params.rating * weight;
    }
    return Math.round(clamp(estimate, MIN_RATING, MAX_RATING) / 10) * 10;
}
