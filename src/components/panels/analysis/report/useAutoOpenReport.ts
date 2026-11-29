import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { getMainLine } from "@/utils/chess";
import { gameHash } from "@/utils/reports/format";
import { listReports, loadReport } from "@/utils/reports/storage";

/**
 * Opens the game's latest saved report as soon as the game is shown, so the board
 * badge and move-list icons appear without visiting the Report tab. Once per game
 * (main line): closing the report keeps it closed.
 */
export function useAutoOpenReport() {
    const store = useContext(TreeStateContext)!;
    const root = useStore(store, (s) => s.root);
    const activeReport = useStore(store, (s) => s.report.active ?? null);
    const setActiveReport = useStore(store, (s) => s.setActiveReport);
    const mainLine = useMemo(() => getMainLine(root), [root]);

    const [hash, setHash] = useState<string | null>(null);
    useEffect(() => {
        let cancelled = false;
        gameHash(root.fen, mainLine).then((h) => {
            if (!cancelled) setHash(h);
        });
        return () => {
            cancelled = true;
        };
    }, [root.fen, mainLine]);

    const opened = useRef<string | null>(null);
    useEffect(() => {
        if (!hash || activeReport || opened.current === hash) return;
        opened.current = hash;
        let cancelled = false;
        listReports(hash)
            .then(async (reports) => {
                const latest = reports[0];
                if (!latest || cancelled) return;
                const report = await loadReport(latest.gameHash, latest.id);
                if (!cancelled) setActiveReport(report);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [hash, activeReport, setActiveReport]);
}
