import { useAtomValue, useSetAtom } from "jotai";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import {
    analysisProgressAtom,
    openGameAtom,
    queueSavedAtom,
} from "@/utils/accounts/analysisSettings";
import { getMainLine } from "@/utils/chess";
import { gameHash } from "@/utils/reports/format";
import { listReports, loadReport, resolveReportHash } from "@/utils/reports/storage";

/** Full main-line hash of the game on the board (null while it is computed). */
export function useGameHash() {
    const store = useContext(TreeStateContext)!;
    const root = useStore(store, (s) => s.root);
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
    return hash;
}

/** True while the account analysis queue is generating this board's report. */
export function useQueueAnalyzing(hash: string | null) {
    const queue = useAtomValue(analysisProgressAtom);
    return hash !== null && queue.status === "running" && queue.current === hash;
}

/**
 * Opens the game's latest saved report as soon as the game is shown, so the board
 * badge and move-list icons appear without visiting the Report tab. Once per game
 * (main line): closing the report keeps it closed. While the analysis queue works
 * on this game the report shows that run, and opens its result when it is saved.
 */
export function useAutoOpenReport() {
    const store = useContext(TreeStateContext)!;
    const root = useStore(store, (s) => s.root);
    const activeReport = useStore(store, (s) => s.report.active ?? null);
    const setActiveReport = useStore(store, (s) => s.setActiveReport);
    const mainLine = useMemo(() => getMainLine(root), [root]);
    const full = useGameHash();
    const analyzing = useQueueAnalyzing(full);
    const saved = useAtomValue(queueSavedAtom);
    const savedHere = saved !== null && saved.hash === full ? saved.at : null;

    // Tell the queue which game is open, so it analyzes this one while the board is shown.
    const setOpenGame = useSetAtom(openGameAtom);
    useEffect(() => {
        setOpenGame(full);
        return () => setOpenGame(null);
    }, [full, setOpenGame]);

    const [hash, setHash] = useState<string | null>(null);
    useEffect(() => {
        let cancelled = false;
        resolveReportHash(root.fen, mainLine).then((h) => {
            if (!cancelled) setHash(h);
        });
        return () => {
            cancelled = true;
        };
    }, [root.fen, mainLine, savedHere]);

    // A report of an earlier part of the main line is not this game's analysis:
    // hide it while the queue builds the real one.
    useEffect(() => {
        if (analyzing && activeReport && activeReport.gameHash !== full) setActiveReport(null);
    }, [analyzing, activeReport, full, setActiveReport]);

    const opened = useRef<string | null>(null);
    // The queue just saved this game's report: show it, replacing any older one.
    const shown = useRef<number | null>(null);
    useEffect(() => {
        if (savedHere === null || !full || shown.current === savedHere) return;
        shown.current = savedHere;
        opened.current = full;
        let cancelled = false;
        listReports(full)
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
    }, [savedHere, full, setActiveReport]);

    useEffect(() => {
        if (!hash || activeReport || opened.current === hash || analyzing) return;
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
    }, [hash, activeReport, setActiveReport, analyzing]);
}
