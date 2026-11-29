import type { Color } from "chessops";
import type { ScoreValue } from "@/bindings";

const CAP = 1000;

/** White-relative centipawns, mates and tablebase wins capped at ±1000. */
function cp(score: ScoreValue): number {
    if (score.type === "cp") return Math.max(-CAP, Math.min(CAP, score.value));
    return score.value > 0 ? CAP : score.value < 0 ? -CAP : 0;
}

/**
 * Average centipawn loss per side. `scores[i]` is the engine score (white's point
 * of view) of the position after `i` moves; `movers[i]` is who played move `i + 1`.
 * Moves without a score on either side are skipped.
 */
export function averageCentipawnLoss(
    scores: (ScoreValue | null | undefined)[],
    movers: Color[],
): Record<Color, number> {
    const sum = { white: 0, black: 0 };
    const n = { white: 0, black: 0 };
    movers.forEach((color, i) => {
        const before = scores[i];
        const after = scores[i + 1];
        if (!before || !after) return;
        const diff = cp(before) - cp(after);
        sum[color] += Math.max(0, color === "white" ? diff : -diff);
        n[color]++;
    });
    return {
        white: n.white ? sum.white / n.white : 0,
        black: n.black ? sum.black / n.black : 0,
    };
}
