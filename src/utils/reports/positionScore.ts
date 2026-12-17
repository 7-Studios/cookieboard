import type { Score } from "@/bindings";
import type { ClassifiedMove } from "@/utils/classification/types";
import type { GameReport } from "./format";

/**
 * Evaluation of the shown position from the open report, for positions whose tree
 * node has no score (reports opened from disk or made by the background queue are not
 * written into the game tree).
 */
export function reportScore(
    report: GameReport | null | undefined,
    move: ClassifiedMove | null,
    node: { halfMoves: number; fen: string },
): Score | null {
    if (!report) return null;
    if (move) {
        const best = report.analysis[move.ply]?.best[0]?.score;
        if (best) return best;
        return move.scoreAfter ? { value: move.scoreAfter, wdl: null } : null;
    }
    const first = report.classified[0];
    // The starting position of the report, before its first move.
    if (!first || first.fenBefore !== node.fen || first.halfMoves - 1 !== node.halfMoves)
        return null;
    return report.analysis[0]?.best[0]?.score ?? null;
}
