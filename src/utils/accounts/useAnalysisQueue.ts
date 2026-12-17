import { useRouterState } from "@tanstack/react-router";
import { resolve } from "@tauri-apps/api/path";
import { exists } from "@tauri-apps/plugin-fs";
import { useAtomValue, useSetAtom, useAtom, useStore } from "jotai";
import { useEffect, useState } from "react";
import { commands, type AnalysisGame } from "@/bindings";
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
import { analysisPlan } from "./analysisPlan";
import {
    batchAtom,
    queuePausedAtom,
    queueResourcesAtom,
    resourceLimits,
    engineResources,
    analysisProgressAtom,
    analysisSettingsAtom,
    foregroundReportsAtom,
    type QueueState,
} from "./analysisSettings";
import { loadFavorites } from "./favorites";
import { accountSyncKey } from "./syncSettings";

const id = "account-background";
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
    const busy = useAtomValue(foregroundReportsAtom) > 0 || (board && !!tab && tab.type !== "new");
    const update = useSetAtom(analysisProgressAtom);
    const [revision, reload] = useState(0);
    const [power, setPower] = useState(false);
    useEffect(() => {
        const refresh = () => reload((n) => n + 1);
        window.addEventListener("analysis-refresh", refresh);
        return () => window.removeEventListener("analysis-refresh", refresh);
    }, []);
    useEffect(() => {
        if (settings.onBattery || !active || !sessions.length) return;
        let polling = true;
        const poll = async () => {
            const connected = await commands.externalPower().catch(() => false);
            if (polling) setPower(connected);
        };
        void poll();
        const timer = setInterval(poll, 15000);
        return () => {
            polling = false;
            clearInterval(timer);
        };
    }, [settings.onBattery, active, sessions.length]);
    const powered = power || settings.onBattery;

    useEffect(() => {
        let stopped = false;
        let analyzing = false;
        function publish(patch: Partial<QueueState>) {
            if (!stopped) update((prev) => ({ ...prev, ...patch }));
        }
        async function run() {
            if (stopped) return;
            if (!sessions.length) {
                publish({ status: "idle", coverage: {}, bytes: 0, pending: 0, error: undefined });
                return;
            }
            if (converting || busy) {
                publish({ status: "busy" });
                return;
            }
            publish({ status: "loading", error: undefined });
            const [sources, index, inventory] = await Promise.all([
                accounts(sessions),
                reportIndex(),
                commands.reportInventory(),
            ]);
            if (stopped) return;
            const files = checked(inventory);
            const {
                coverage,
                queue: pending,
                owners,
                protectedHashes,
                prune,
            } = analysisPlan(sources, index, files, settings.keep);
            let bytes = files.reduce((n, f) => n + f.bytes, 0);
            // Freeze the manual selection so future syncs do not add games when automation is off.
            if (batch === "all") {
                setBatch(pending.length ? pending.map((g) => g.hash) : null);
                return;
            }
            const selected = batch && !settings.enabled ? new Set(batch) : null;
            const queue = selected ? pending.filter((g) => selected.has(g.hash)) : pending;
            publish({ coverage: { ...coverage }, bytes, pending: queue.length });
            if (!active) {
                publish({ status: !queue.length ? "done" : paused ? "paused" : "idle" });
                return;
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
            if (!powered) {
                publish({ status: "battery" });
                return;
            }
            const limits = resourceLimits(await commands.memorySize().catch(() => 128));
            if (stopped) return;
            publish({ status: "running" });
            let remaining = queue.length;
            let error: string | undefined;
            let failures = 0;
            for (const game of queue) {
                if (stopped) return;
                analyzing = true;
                try {
                    const resources = engineResources(store.get(queueResourcesAtom), limits);
                    const report = await analyze(game, engine, settings.ms, resources);
                    analyzing = false;
                    if (stopped) return;
                    if (protectedHashes.has(game.hash))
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
                    failures = 0;
                } catch (e) {
                    if (stopped) return;
                    error = String(e);
                    if (++failures >= 3) break;
                } finally {
                    analyzing = false;
                }
            }
            if (!stopped && batch && !error) setBatch(null);
            publish({ status: error ? "error" : "done", error });
        }
        worker = worker.then(run).catch((e) => publish({ status: "error", error: String(e) }));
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
        busy,
        converting,
        powered,
        update,
        active,
        paused,
        batch,
        setBatch,
        store,
    ]);
}
