import { useRouterState } from "@tanstack/react-router";
import { resolve } from "@tauri-apps/api/path";
import { exists } from "@tauri-apps/plugin-fs";
import { useAtomValue, useSetAtom, useAtom, useStore } from "jotai";
import { useEffect, useRef, useState } from "react";
import { commands, type AnalysisGame, type EnginePriority } from "@/bindings";
import {
    currentTabAtom,
    databaseConversionStateAtom,
    enginesAtom,
    sessionsAtom,
    storedDatabasesDirAtom,
} from "@/state/atoms";
import { getDatabasesDir } from "@/utils/directories";
import type { LocalEngine } from "@/utils/engines";
import { checked, indexReport, reportIndex } from "@/utils/reports/archive";
import { computeBookPlies } from "@/utils/reports/book";
import { automaticId, removeDetails, writeReport } from "@/utils/reports/files";
import { buildReport } from "@/utils/reports/format";
import { refreshReports } from "@/utils/reports/storage";
import type { Session } from "@/utils/session";
import { ANALYSIS_WINDOW, analysisPlan } from "./analysisPlan";
import {
    addSpeedSample,
    analysisSpeedAtom,
    speedKey,
    batchAtom,
    queuePausedAtom,
    queueResourcesAtom,
    resourceLimits,
    engineResources,
    analysisProgressAtom,
    analysisSettingsAtom,
    foregroundReportsAtom,
    openGameAtom,
    queueProgressId,
    queueSavedAtom,
    type QueueState,
} from "./analysisSettings";
import { loadFavorites } from "./favorites";
import { accountSyncKey } from "./syncSettings";

const id = queueProgressId;
// An interrupted run releases Stockfish before another effect starts a new process.
let worker = Promise.resolve();

async function accounts(sessions: Session[]) {
    const dir = await getDatabasesDir();
    const sources = sessions.flatMap((s) => [
        { type: "chesscom" as const, name: s.chessCom?.username },
        { type: "lichess" as const, name: s.lichess?.account.username },
    ]);
    const rows = await Promise.all(
        sources.map(async ({ type, name }) => {
            if (!name) return null;
            const file = await resolve(dir, name + "_" + type + ".duckdb");
            if (!(await exists(file))) return null;
            const [games, favorites] = await Promise.all([
                commands.analysisGames(file, name),
                loadFavorites(file, true),
            ]);
            return { key: accountSyncKey(type, name), games: checked(games), favorites };
        }),
    );
    return rows.filter((r) => r !== null);
}

async function analyze(
    game: AnalysisGame,
    engine: LocalEngine,
    ms: number,
    resources: ReturnType<typeof engineResources>,
    priority: EnginePriority,
) {
    const [initialFen, line] = game.line.split("\n");
    const moves = line.split(" ");
    const goMode = { t: "Time" as const, c: ms };
    const analysis = checked(
        await commands.analyzeGame(
            id,
            engine.path,
            goMode,
            {
                fen: initialFen,
                moves,
                earlyStop: true,
                priority,
                referenceDb: null,
                annotateNovelties: false,
                reversed: true,
            },
            [
                { name: "Threads", value: String(resources.threads) },
                { name: "Hash", value: String(resources.hashMb) },
            ],
        ),
    );
    const report = buildReport({
        initialFen,
        moves,
        gameHash: game.hash,
        goMode,
        analysis,
        engine: {
            id: engine.id,
            name: engine.name,
            path: engine.path,
            version: engine.version || null,
        },
        options: {
            ...resources,
            adaptive: true,
            multiPv: 2,
            reversed: true,
            annotateNovelties: false,
            showVariations: true,
        },
        players: { white: game.white, black: game.black },
        bookPlies: await computeBookPlies(initialFen, moves, analysis),
    });
    if (
        report.classified.length !== moves.length ||
        !report.classified.some((m) => m.accuracy !== null)
    )
        throw new Error("Incomplete Stockfish analysis");
    report.id = automaticId;
    return report;
}

export function useAnalysisQueue() {
    const settings = useAtomValue(analysisSettingsAtom);
    const [batch, setBatch] = useAtom(batchAtom);
    const paused = useAtomValue(queuePausedAtom);
    const active = !paused && (settings.enabled || batch !== null);
    const store = useStore();
    const sessions = useAtomValue(sessionsAtom);
    const dir = useAtomValue(storedDatabasesDirAtom);
    const engines = useAtomValue(enginesAtom);
    const engine = engines?.find(
        (e): e is LocalEngine => e.type === "local" && /stockfish/i.test(e.name),
    );
    const converting = useAtomValue(databaseConversionStateAtom).inProgress;
    const tab = useAtomValue(currentTabAtom);
    const board = useRouterState({ select: (s) => s.location.pathname === "/" });
    const manual = useAtomValue(foregroundReportsAtom) > 0;
    const busy = manual || (board && !!tab && tab.type !== "new");
    // A board tab pauses the queue, except for the game it shows: that one is analyzed
    // there, so the report fills in instead of staying empty until the board is closed.
    const openGame = useAtomValue(openGameAtom);
    // A report the user started still pauses the queue completely.
    const focus = busy && !manual ? openGame : null;
    const saved = useSetAtom(queueSavedAtom);
    const update = useSetAtom(analysisProgressAtom);
    const [revision, reload] = useState(0);
    // Read by the run, so opening the game Stockfish is already on keeps that run going.
    const gate = useRef({ busy, focus });
    const running = useRef<string | null>(null);
    useEffect(() => {
        const previous = gate.current;
        gate.current = { busy, focus };
        if (previous.busy === busy && previous.focus === focus) return;
        const game = running.current;
        // Keep the game Stockfish is on when the board closes or shows that same game.
        // The run re-checks this before its next game.
        if (game && (!busy || game === focus)) return;
        reload((n) => n + 1);
    }, [busy, focus]);
    useEffect(() => {
        const refresh = () => reload((n) => n + 1);
        window.addEventListener("analysis-refresh", refresh);
        return () => window.removeEventListener("analysis-refresh", refresh);
    }, []);

    useEffect(() => {
        let stopped = false;
        let analyzing = false;
        function publish(patch: Partial<QueueState>) {
            if (!stopped) update((prev) => ({ ...prev, ...patch }));
        }
        async function run() {
            if (stopped) return;
            const { busy, focus } = gate.current;
            if (!sessions.length) {
                publish({ status: "idle", coverage: {}, bytes: 0, pending: 0, error: undefined });
                return;
            }
            if (converting || (busy && !focus)) {
                publish({ status: "busy", current: undefined });
                return;
            }
            publish({ status: "loading", error: undefined, current: undefined });
            const [sources, index, inventory] = await Promise.all([
                accounts(sessions),
                reportIndex(),
                commands.reportInventory(),
            ]);
            if (stopped) return;
            const files = checked(inventory);
            const { coverage, queue, owners, protectedHashes, prune } = analysisPlan(
                sources,
                index,
                files,
                settings.keep,
                // Settings saved before 1.1.2 have no window: use the default.
                settings.window === undefined ? ANALYSIS_WINDOW : settings.window,
            );
            const total = queue.length;
            let bytes = files.reduce((n, f) => n + f.bytes, 0);
            // A one-off run covers every pending game, including games synced while it runs,
            // newest first. Lists saved by older versions are widened the same way.
            if (Array.isArray(batch)) {
                setBatch("all");
                return;
            }
            publish({ coverage: { ...coverage }, bytes, pending: queue.length });
            if (!active) {
                publish({ status: paused ? "paused" : !queue.length ? "done" : "idle" });
                return;
            }
            if (busy) {
                const game = queue.find((g) => g.hash === focus);
                if (!game) {
                    publish({ status: "busy", current: undefined });
                    return;
                }
                queue.splice(0, queue.length, game);
            }
            const pruned = new Set<string>();
            for (const hash of prune) {
                if (stopped) return;
                await removeDetails(hash, automaticId);
                pruned.add(hash);
            }
            bytes -= files
                .filter((f) => pruned.has(f.hash) && f.name.startsWith("automatic."))
                .reduce((n, f) => n + f.bytes, 0);
            publish({ bytes });
            if (!queue.length) {
                if (batch) setBatch(null);
                publish({ status: "done" });
                return;
            }
            if (!engine) {
                publish({ status: "engine" });
                return;
            }
            const limits = resourceLimits(await commands.memorySize().catch(() => 128));
            if (stopped) return;
            publish({ status: "running" });
            // Counts every pending game, also when only the open board's game runs now.
            let remaining = total;
            let error: string | undefined;
            let failures = 0;
            for (const game of queue) {
                if (stopped) return;
                const now = gate.current;
                if (now.busy !== busy || now.focus !== focus) {
                    reload((n) => n + 1);
                    return;
                }
                analyzing = true;
                running.current = game.hash;
                publish({ current: game.hash });
                try {
                    const resources = engineResources(store.get(queueResourcesAtom), limits);
                    const priority = settings.priority ?? "normal";
                    const started = performance.now();
                    const report = await analyze(game, engine, settings.ms, resources, priority);
                    const moves = report.classified.length;
                    if (moves)
                        store.set(analysisSpeedAtom, (stats) =>
                            addSpeedSample(
                                stats,
                                speedKey(priority, settings.ms),
                                moves,
                                performance.now() - started,
                            ),
                        );
                    analyzing = false;
                    if (stopped) return;
                    // The open board needs the full report to show it, even for an archived game.
                    if (protectedHashes.has(game.hash) || game.hash === focus)
                        bytes += await writeReport(report, settings.compress);
                    await indexReport(report);
                    if (!index.has(game.hash)) {
                        for (const key of owners.get(game.hash) ?? []) {
                            coverage[key] = { ...coverage[key], done: coverage[key].done + 1 };
                        }
                    }
                    remaining--;
                    publish({ coverage: { ...coverage }, bytes, pending: remaining });
                    refreshReports(game.hash);
                    saved({ hash: game.hash, at: Date.now() });
                    failures = 0;
                } catch (e) {
                    if (stopped) return;
                    error = String(e);
                    if (++failures >= 3) break;
                } finally {
                    analyzing = false;
                    running.current = null;
                }
            }
            if (!stopped && batch && !error && !busy) setBatch(null);
            // After the open board's game the rest of the queue waits for the board to close.
            publish({
                status: error ? "error" : busy ? "busy" : "done",
                error,
                current: undefined,
            });
            // The board closed or changed while its game ran: start over with the new state.
            const now = gate.current;
            if (!stopped && (now.busy !== busy || now.focus !== focus)) reload((n) => n + 1);
        }
        worker = worker
            .then(run)
            .catch((e) => publish({ status: "error", error: String(e), current: undefined }));
        return () => {
            stopped = true;
            if (analyzing) void commands.cancelAnalysis(id);
        };
    }, [
        revision,
        settings,
        engine,
        sessions,
        dir,
        saved,
        converting,
        update,
        active,
        paused,
        batch,
        setBatch,
        store,
    ]);
}
