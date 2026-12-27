import { useSetAtom } from "jotai";
import { useContext, useEffect, useState } from "react";
import { useStore } from "zustand";
import { commands } from "@/bindings";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { foregroundReportsAtom } from "@/utils/accounts/analysisSettings";
import { getMainLine } from "@/utils/chess";
import type { LocalEngine } from "@/utils/engines";
import { checked } from "@/utils/reports/archive";
import { computeBookPlies } from "@/utils/reports/book";
import { buildReport, gameHash } from "@/utils/reports/format";

/** At most, for each position: the search stops sooner once its choice is steady. */
const TIME_MS = 1500;
let runs = 0;

/**
 * Reviews a training game once it is over. The report stays with the tab: a training game
 * is not one of the player's games, so nothing is added to their history or statistics.
 */
export function useTrainingReport(engine: LocalEngine | null, enabled: boolean) {
    const store = useContext(TreeStateContext)!;
    const report = useStore(store, (s) => s.report.active);
    const [failed, setFailed] = useState(false);
    const pause = useSetAtom(foregroundReportsAtom);
    const wanted = !!engine && enabled && !report;

    useEffect(() => {
        if (!engine || !wanted) return;
        const { root, headers } = store.getState();
        const moves = getMainLine(root);
        if (!moves.length) return;
        const id = `training_report_${++runs}`;
        let active = true;
        setFailed(false);
        // The queue of reports waits meanwhile.
        pause((n) => n + 1);
        (async () => {
            const goMode = { t: "Time", c: TIME_MS } as const;
            const analysis = checked(
                await commands.analyzeGame(
                    id,
                    engine.path,
                    goMode,
                    {
                        earlyStop: true,
                        annotateNovelties: false,
                        fen: root.fen,
                        referenceDb: null,
                        reversed: false,
                        moves,
                    },
                    (engine.settings ?? []).map((s) => ({
                        ...s,
                        value: s.value?.toString() ?? "",
                    })),
                ),
            );
            const built = buildReport({
                gameHash: await gameHash(root.fen, moves),
                initialFen: root.fen,
                moves,
                analysis,
                engine: {
                    id: engine.id,
                    name: engine.name,
                    version: engine.version || null,
                    path: engine.path,
                },
                goMode,
                options: {
                    reversed: false,
                    annotateNovelties: false,
                    multiPv: 2,
                    adaptive: true,
                    showVariations: false,
                },
                bookPlies: await computeBookPlies(root.fen, moves, analysis),
                players: { white: headers.white || null, black: headers.black || null },
            });
            if (active) store.getState().setActiveReport(built);
        })()
            .catch(() => active && setFailed(true))
            .finally(() => pause((n) => n - 1));
        return () => {
            active = false;
            void commands.cancelAnalysis(id).catch(() => {});
        };
    }, [engine, wanted, store, pause]);

    return { report: enabled ? (report ?? null) : null, analysing: wanted && !failed };
}
