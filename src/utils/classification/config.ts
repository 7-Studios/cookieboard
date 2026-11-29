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

    /** Miss: the mover had at least this win% before the move (a convertible edge)... */
    missMinWinBefore: 70,
    /** ...the opponent's previous move gave away at least this much... */
    missOpponentErrorMin: 10,
    /**
     * ...and the move gives back at least this much. No upper bound: chess.com calls
     * even blunder-sized give-backs right after the opponent's error a Miss.
     */
    missMinLoss: 10,
} as const;

export type ClassificationConfig = { [K in keyof typeof CLASSIFICATION_CONFIG]: number };
