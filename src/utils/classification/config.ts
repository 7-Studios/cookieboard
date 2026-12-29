/**
 * Move classification thresholds (chess.com-style).
 * All values are win-percentage points (0–100) from the mover's point of view.
 * Tune here; nothing else hardcodes these numbers.
 */
export const CLASSIFICATION_CONFIG = {
    /** Loss below this is "Excellent" (and the ceiling for Brilliant). */
    excellent: 2,
    /** Loss below this is "Good". A missed opportunity is "Miss" only below this own loss. */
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
    /** Brilliant: without the sacrifice, the mover must not be winning easily anyway. */
    brilliantMaxAlternative: 85,

    /** Minimum advantage offered by the opponent to detect a non-material opportunity. */
    missOpponentErrorMin: 10,
    /** Minimum loss for a positional Miss. Material gains and forks use the Good cutoff. */
    missMinLoss: 10,

    /** Miss (material): the engine's line wins at least this many pawns of material... */
    missMinMaterial: 1,
    /** ...within this many plies of its principal variation. */
    missLineDepth: 6,
} as const;

export type ClassificationConfig = { [K in keyof typeof CLASSIFICATION_CONFIG]: number };
