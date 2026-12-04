/**
 * Move classification thresholds (chess.com-style).
 * All values are win-percentage points (0–100) from the mover's point of view.
 * Tune here; nothing else hardcodes these numbers.
 */
export const CLASSIFICATION_CONFIG = {
    /** Loss below this is "Excellent" (and the ceiling for Brilliant). */
    excellent: 2,
    /** Loss below this is "Good". */
    good: 5,
    /** Loss below this is "Inaccuracy". */
    inaccuracy: 10,
    /** Loss below this is "Mistake"; at or above it is "Blunder". */
    mistake: 20,

    /** Great: the second-best engine move must lose at least this much. */
    greatSecondBestGap: 10,
    /**
     * Great also requires the move to change the expected result: the outcome
     * bucket after the move differs from the bucket after the second-best move.
     * Buckets: winning >= winningAt, losing <= losingAt, otherwise drawish.
     */
    winningAt: 70,
    losingAt: 30,

    /** Brilliant: the mover must not be trivially winning before the move. */
    brilliantMaxWinBefore: 97,
    /** Brilliant: the resulting position must keep at least this win%. */
    brilliantMinWinAfter: 50,

    /**
     * Miss: a missed chance, not a move that loses something on its own. The
     * opponent's previous move gave away at least this much (e.g. hung a piece)...
     */
    missOpponentErrorMin: 10,
    /** ...the move lets at least this much of that gift slip away... */
    missMinLoss: 10,
    /**
     * ...and the mover ends up at most this much below where they stood before the
     * gift. Dropping further means the move also cost something by itself
     * (material, a tactic against you), so it is graded as Mistake/Blunder instead.
     */
    missMaxOwnLoss: 5,

    /** Miss (material): the engine's line wins at least this many pawns of material... */
    missMinMaterial: 1,
    /** ...within this many plies of its principal variation. */
    missLineDepth: 6,
} as const;

export type ClassificationConfig = { [K in keyof typeof CLASSIFICATION_CONFIG]: number };
