import { useAtomValue } from "jotai";
import { useContext, useEffect } from "react";
import { useStore } from "zustand";
import { commands } from "@/bindings";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { activeTabAtom, enginesAtom } from "@/state/atoms";
import { classificationKey, classifyGame } from "@/utils/classification/classify";
import { findMoveClassification } from "@/utils/classification/lookup";
import { getVariationLine } from "@/utils/chess";
import type { GameReport, StoredPositionAnalysis } from "@/utils/reports/format";
import { getNodeAtPath } from "@/utils/treeReducer";

/**
 * Engine time per position at most; the engine stops earlier once its top lines
 * are stable (earlyStop, see analyze_game).
 */
export const LIVE_MOVE_TIME_MS = 3000;

/** Engine analyses of positions (by FEN), seeded from the active report. */
const cache = new Map<string, StoredPositionAnalysis>();
const seeded = new WeakSet<GameReport>();

function seed(report: GameReport) {
    if (seeded.has(report)) return;
    seeded.add(report);
    report.analysis.forEach((a, i) => {
        const fen = i === 0 ? report.initialFen : report.classified[i - 1]?.fenAfter;
        if (fen && a.best.length > 0) cache.set(fen, a);
    });
}

let runCounter = 0;

/**
 * Classifies moves played off the active report's main line: when the current
 * move has no classification, the engine analyses the positions before and after
 * it (MultiPV 2) and the same rules as the report classify it. One move at a time:
 * moving elsewhere cancels the running analysis. Results are kept in the tree
 * store (report.live) so coming back does not analyse again; they never change the
 * game's accuracy or Game Rating.
 */
export function useLiveClassification() {
    const store = useContext(TreeStateContext)!;
    const tab = useAtomValue(activeTabAtom);
    const engines = useAtomValue(enginesAtom);
    const report = useStore(store, (s) => s.report.active);
    const position = useStore(store, (s) => s.position);
    const inProgress = useStore(store, (s) => s.report.inProgress);

    useEffect(() => {
        if (!report || inProgress || position.length === 0) return;
        const state = store.getState();
        const node = getNodeAtPath(state.root, position);
        if (!node?.move) return;
        if (findMoveClassification(state.report, node.halfMoves, node.fen)) return;
        const engine = (engines ?? []).find(
            (e) =>
                e.type === "local" && (e.id === report.engine.id || e.path === report.engine.path),
        );
        if (!engine || engine.type !== "local") return;

        seed(report);
        const parentPath = position.slice(0, -1);
        const parent = getNodeAtPath(state.root, parentPath);
        const line = getVariationLine(state.root, position);
        const uci = line[line.length - 1];
        if (!parent || !uci) return;
        const key = classificationKey(node.halfMoves, node.fen);
        const id = `live_${tab}_${++runCounter}`;
        let cancelled = false;
        state.setLivePending(key);

        (async () => {
            let before = cache.get(parent.fen);
            let after = cache.get(node.fen);
            // Engine lines in the tree (e.g. the report's variations) follow the
            // principal variation already analysed: the position after its first
            // move keeps the same line, one move shorter. No engine run needed.
            if (before && !after) {
                const pv = before.best[0];
                if (pv && pv.sanMoves[0] === node.san && pv.uciMoves.length > 1) {
                    after = {
                        best: [
                            {
                                ...pv,
                                uciMoves: pv.uciMoves.slice(1),
                                sanMoves: pv.sanMoves.slice(1),
                            },
                        ],
                        novelty: false,
                        is_sacrifice: false,
                    } as StoredPositionAnalysis;
                    cache.set(node.fen, after);
                }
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
                        fen: parent.fen,
                        moves: [uci],
                        reversed: false,
                        annotateNovelties: false,
                        referenceDb: null,
                        earlyStop: true,
                    },
                    settings,
                );
                if (cancelled || res.status !== "ok") return;
                [before, after] = res.data as StoredPositionAnalysis[];
                if (before?.best.length) cache.set(parent.fen, before);
                if (after?.best.length) cache.set(node.fen, after);
            }
            if (!before) return;
            // With the move before it analysed too, Miss (failing to punish the
            // opponent's error) can be recognised.
            const grand =
                parentPath.length > 0 ? getNodeAtPath(state.root, parentPath.slice(0, -1)) : null;
            const grandAnalysis = grand ? cache.get(grand.fen) : undefined;
            const input =
                grand && grandAnalysis && line.length >= 2
                    ? {
                          initialFen: grand.fen,
                          moves: line.slice(-2),
                          analysis: [grandAnalysis, before, ...(after ? [after] : [])],
                      }
                    : {
                          initialFen: parent.fen,
                          moves: [uci],
                          analysis: [before, ...(after ? [after] : [])],
                      };
            const result = classifyGame({ ...input, bookPlies: 0 });
            const move = result.moves[result.moves.length - 1];
            if (!move || cancelled) return;
            store
                .getState()
                .setLiveClassification(key, {
                    ...move,
                    halfMoves: node.halfMoves,
                    fenAfter: node.fen,
                });
        })()
            .catch(() => {})
            .finally(() => {
                const s = store.getState();
                if (s.report.livePending === key) s.setLivePending(null);
            });

        return () => {
            cancelled = true;
            commands.cancelAnalysis(id).catch(() => {});
            const s = store.getState();
            if (s.report.livePending === key) s.setLivePending(null);
        };
    }, [report, inProgress, position, engines, tab, store]);
}
