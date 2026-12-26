import { commands } from "@/bindings";
import { classifyGame } from "@/utils/classification/classify";
import type { LocalEngine } from "@/utils/engines";
import type { GameReport, StoredPositionAnalysis } from "@/utils/reports/format";

/**
 * Engine time per position at most; the engine stops earlier once its top lines
 * are stable (earlyStop, see analyze_game).
 */
export const LIVE_MOVE_TIME_MS = 3000;

/** Engine analyses of positions (by FEN), seeded from the active report. */
const cache = new Map<string, StoredPositionAnalysis>();
const seeded = new WeakSet<GameReport>();

export function seedAnalyses(report: GameReport) {
    if (seeded.has(report)) return;
    seeded.add(report);
    report.analysis.forEach((a, i) => {
        const fen = i === 0 ? report.initialFen : report.classified[i - 1]?.fenAfter;
        if (fen && a.best.length > 0) cache.set(fen, a);
    });
}

/** The analysis of a position, when a report or a graded move already has it. */
export const knownAnalysis = (fen: string) => cache.get(fen);

/**
 * Classifies one move with the report's rules: the engine analyses the positions before and
 * after it (MultiPV 2) unless both are known. Null when the analysis fails or is cancelled
 * (`commands.cancelAnalysis(id)`).
 */
export async function gradeMove({
    engine,
    id,
    grand,
    fen,
    move,
}: {
    engine: LocalEngine;
    id: string;
    /** The move before, with the position it was played from. */
    grand: { fen: string; uci: string } | null;
    /** The position the move was played from. */
    fen: string;
    /** `fen` is the position after it. */
    move: { uci: string; san: string | null; fen: string };
}) {
    let before = cache.get(fen);
    let after = cache.get(move.fen);
    // Engine lines (e.g. the report's variations) follow the principal variation already
    // analysed: the position after its first move keeps the same line, one move shorter.
    // No engine run needed.
    const pv = before?.best[0];
    if (!after && pv && pv.sanMoves[0] === move.san && pv.uciMoves.length > 1) {
        after = {
            best: [{ ...pv, uciMoves: pv.uciMoves.slice(1), sanMoves: pv.sanMoves.slice(1) }],
            novelty: false,
            is_sacrifice: false,
        } as StoredPositionAnalysis;
        cache.set(move.fen, after);
    }
    if (!before || !after) {
        const settings = (engine.settings ?? []).map((s) => ({
            ...s,
            value: s.value?.toString() ?? "",
        }));
        const res = await commands.analyzeGame(
            id,
            engine.path,
            { t: "Time", c: LIVE_MOVE_TIME_MS },
            {
                fen,
                moves: [move.uci],
                reversed: false,
                annotateNovelties: false,
                referenceDb: null,
                earlyStop: true,
            },
            settings,
        );
        if (res.status !== "ok") return null;
        [before, after] = res.data as StoredPositionAnalysis[];
        if (before?.best.length) cache.set(fen, before);
        if (after?.best.length) cache.set(move.fen, after);
    }
    if (!before) return null;
    const grandAnalysis = grand ? cache.get(grand.fen) : undefined;
    const end = after ? [after] : [];
    const { moves } = classifyGame(
        grand && grandAnalysis
            ? {
                  initialFen: grand.fen,
                  moves: [grand.uci, move.uci],
                  analysis: [grandAnalysis, before, ...end],
                  bookPlies: 0,
              }
            : { initialFen: fen, moves: [move.uci], analysis: [before, ...end], bookPlies: 0 },
    );
    return moves.at(-1) ?? null;
}
