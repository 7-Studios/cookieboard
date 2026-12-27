import { useContext, useEffect } from "react";
import { commands } from "@/bindings";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { gradeMove } from "@/components/panels/analysis/report/gradeMove";
import { getMainLine } from "@/utils/chess";
import { classificationKey } from "@/utils/classification/classify";
import { findMoveClassification } from "@/utils/classification/lookup";
import type { LocalEngine } from "@/utils/engines";
import type { TreeNode } from "@/utils/treeReducer";

let runs = 0;

/**
 * Grades the moves of a game while it is played, newest first and one at a time. Unlike in the
 * analysis, a new move does not cancel the one being graded: the answer often comes sooner.
 */
export function useTrainingGrades(engine: LocalEngine | null, start: number, enabled: boolean) {
    const store = useContext(TreeStateContext)!;

    useEffect(() => {
        if (!engine || !enabled) return;
        let active = true;
        let running: string | null = null;
        const failed = new Set<string>();

        const next = () => {
            const { root, report } = store.getState();
            const line: TreeNode[] = [root];
            while (line.at(-1)!.children[0]) line.push(line.at(-1)!.children[0]);
            for (let i = line.length - 1; i > start; i--) {
                const { halfMoves, fen } = line[i];
                const key = classificationKey(halfMoves, fen);
                if (!failed.has(key) && !findMoveClassification(report, halfMoves, fen))
                    return { line, i, key, moves: getMainLine(root) };
            }
            return null;
        };

        const run = async () => {
            if (running) return;
            for (let job = next(); active && job; job = next()) {
                const { line, i, key, moves } = job;
                running = `training_grade_${++runs}`;
                store.getState().setLivePending(key);
                const move = await gradeMove({
                    engine,
                    id: running,
                    grand: i > 1 ? { fen: line[i - 2].fen, uci: moves[i - 2] } : null,
                    fen: line[i - 1].fen,
                    move: { uci: moves[i - 1], san: line[i].san, fen: line[i].fen },
                }).catch(() => null);
                if (!active) return;
                if (move) {
                    const { halfMoves, fen } = line[i];
                    store
                        .getState()
                        .setLiveClassification(key, { ...move, halfMoves, fenAfter: fen });
                } else {
                    failed.add(key);
                    store.getState().setLivePending(null);
                }
                running = null;
            }
        };
        const unsubscribe = store.subscribe(() => void run());
        void run();
        return () => {
            active = false;
            unsubscribe();
            if (running) void commands.cancelAnalysis(running).catch(() => {});
            // Out of sight with the other aids. Shown again, they come from the analyses kept.
            store.setState((s) => ({ report: { ...s.report, live: {}, livePending: null } }));
        };
    }, [engine, enabled, start, store]);
}
