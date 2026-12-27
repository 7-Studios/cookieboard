import type { Color } from "chessops";
import type { ClassifiedMove } from "@/utils/classification/types";
import type { GameReport } from "@/utils/reports/format";
import { reviewMistakes } from "@/utils/reports/mistakes";

/** A position without its move counters, as the profile and its games identify it. */
export const positionKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

/** Positions worth another try, at most. */
const MOMENTS = 5;

const mean = (moves: ClassifiedMove[]) => {
    const known = moves.flatMap((m) => m.accuracy ?? []);
    return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};

/**
 * The player's side of a training game. Moves before its start were not theirs to find, and
 * the ones played after a hint or a takeback are told apart.
 */
export function summarizeTraining(
    report: GameReport,
    color: Color,
    start: number,
    helped: string[],
) {
    const aided = new Set(helped);
    const own = report.classified.filter((m) => m.color === color && m.ply > start);
    const errors = reviewMistakes(report, color).filter((m) => m.ply > start);
    const worst = errors.toSorted((a, b) => (b.loss ?? 0) - (a.loss ?? 0)).slice(0, MOMENTS);
    const alone = own.filter((m) => !aided.has(positionKey(m.fenBefore)));
    return {
        accuracy: mean(own),
        /** The accuracy of the moves found without help. */
        unaided: mean(alone),
        aidedMoves: own.length - alone.length,
        mistakes: errors.filter((m) => m.classification !== "blunder").length,
        blunders: errors.filter((m) => m.classification === "blunder").length,
        /** Where most was lost, in the order of the game. */
        moments: worst.toSorted((a, b) => a.ply - b.ply),
        biggest: worst[0] ?? null,
    };
}
