import { useAtomValue } from "jotai";
import { useContext, useEffect } from "react";
import { useStore } from "zustand";
import { commands } from "@/bindings";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { activeTabAtom, enginesAtom } from "@/state/atoms";
import { classificationKey } from "@/utils/classification/classify";
import { findMoveClassification } from "@/utils/classification/lookup";
import { getVariationLine } from "@/utils/chess";
import { getNodeAtPath } from "@/utils/treeReducer";
import { gradeMove, seedAnalyses } from "./gradeMove";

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

        seedAnalyses(report);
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
            const move = await gradeMove({
                engine,
                id,
                // With the move before it analysed too, Miss (failing to punish the
                // opponent's error) can be recognised.
                grand:
                    parentPath.length > 0 && line.length >= 2
                        ? {
                              fen: getNodeAtPath(state.root, parentPath.slice(0, -1)).fen,
                              uci: line[line.length - 2],
                          }
                        : null,
                fen: parent.fen,
                move: { uci, san: node.san, fen: node.fen },
            });
            if (!move || cancelled) return;
            store.getState().setLiveClassification(key, {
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
