import type { Color } from "chessops";
import type { ScoreValue } from "@/bindings";
import type { Classification, ClassifiedMove } from "@/utils/classification/types";
import type { GameReport } from "./format";

const REVIEWED = new Set<Classification>(["mistake", "miss", "blunder"]);
const GOOD = new Set<Classification>(["brilliant", "great", "best", "excellent", "good"]);

/** The moves worth reviewing: one side's mistakes, or both sides' without a `color`. */
export function reviewMistakes(report: GameReport, color: Color | null): ClassifiedMove[] {
    return report.classified.filter(
        (m) =>
            m.classification !== null &&
            REVIEWED.has(m.classification) &&
            (color === null || m.color === color),
    );
}

export type TryResult = "best" | "good" | "same" | "wrong" | "checking";

/**
 * How a move tried in place of a mistake did. `live` is its classification once the
 * engine has looked at it; until then (`pending`) the answer is not known.
 */
export function tryResult(
    mistake: Pick<ClassifiedMove, "san" | "bestSan">,
    san: string,
    live: Classification | null,
    pending: boolean,
): TryResult {
    if (san === mistake.bestSan) return "best";
    if (san === mistake.san) return "same";
    if (live) return GOOD.has(live) ? "good" : "wrong";
    return pending ? "checking" : "wrong";
}

/** A score from the mover's side in pawns ("1.6", "−2.9") or moves to mate ("M3", "−M3"). */
export function sideScore(score: ScoreValue, color: Color): string {
    const value = color === "white" ? score.value : -score.value;
    const text = score.type === "cp" ? Math.abs(value / 100).toFixed(1) : `M${Math.abs(value)}`;
    return value < 0 && text !== "0.0" ? `−${text}` : text;
}

/** Pawns lost between two scores, or null when a mate makes the difference meaningless. */
export function scoreChange(before: ScoreValue, after: ScoreValue, color: Color): number | null {
    if (before.type !== "cp" || after.type !== "cp") return null;
    const change = (after.value - before.value) / 100;
    return Math.round((color === "white" ? change : -change) * 10) / 10;
}
