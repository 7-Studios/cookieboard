import type { GameReport } from "@/utils/reports/format";
import { classificationKey } from "./classify";
import type { ClassifiedMove } from "./types";

const indexCache = new WeakMap<GameReport, Map<string, ClassifiedMove>>();

function getIndex(report: GameReport): Map<string, ClassifiedMove> {
    let index = indexCache.get(report);
    if (!index) {
        index = new Map(
            report.classified.map((m) => [classificationKey(m.halfMoves, m.fenAfter), m]),
        );
        indexCache.set(report, index);
    }
    return index;
}

/** Classified move for a tree node, if the active report covers it. */
export function findClassifiedMove(
    report: GameReport | null | undefined,
    halfMoves: number,
    fen: string | undefined,
): ClassifiedMove | null {
    if (!report || !fen) return null;
    return getIndex(report).get(classificationKey(halfMoves, fen)) ?? null;
}

/** Classification of a tree node: the active report's, else a live one (see useLiveClassification). */
export function findMoveClassification(
    report: { active?: GameReport | null; live?: Record<string, ClassifiedMove> } | undefined,
    halfMoves: number,
    fen: string | undefined,
): ClassifiedMove | null {
    if (!report || !fen) return null;
    return (
        findClassifiedMove(report.active, halfMoves, fen) ??
        report.live?.[classificationKey(halfMoves, fen)] ??
        null
    );
}
