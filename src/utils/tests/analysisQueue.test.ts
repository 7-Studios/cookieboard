import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { getDefaultStore } from "jotai";
import { expect, test, vi } from "vitest";
import { commands, type AnalysisGame } from "@/bindings";
import { useAnalysisQueue } from "@/utils/accounts/useAnalysisQueue";
import {
    batchAtom,
    queuePausedAtom,
    queueResourcesAtom,
    resourceLimits,
    engineResources,
    analysisProgressAtom,
    analysisSettingsAtom,
} from "@/utils/accounts/analysisSettings";
import { indexReport } from "@/utils/reports/archive";
import { writeReport } from "@/utils/reports/files";

vi.mock("@tanstack/react-router", () => ({ useRouterState: () => false }));
vi.mock("@tauri-apps/api/path", () => ({ resolve: async () => "/db/player_chesscom.duckdb" }));
vi.mock("@tauri-apps/plugin-fs", () => ({ exists: async () => true }));
vi.mock("@/utils/directories", () => ({ getDatabasesDir: async () => "/db" }));
vi.mock("@/utils/accounts/favorites", () => ({ loadFavorites: async () => new Set() }));
vi.mock("@/state/atoms", async () => {
    const { atom } = await import("jotai");
    return {
        enginesAtom: atom([{ type: "local", name: "Stockfish", path: "sf", id: "local" }]),
        sessionsAtom: atom([{ chessCom: { username: "player" } }]),
        storedDatabasesDirAtom: atom("/db"),
        databaseConversionStateAtom: atom({ inProgress: false }),
        currentTabAtom: atom(null),
    };
});
vi.mock("@/utils/reports/book", () => ({ computeBookPlies: async () => 0 }));
vi.mock("@/utils/reports/files", () => ({
    automaticId: "automatic",
    writeReport: vi.fn<typeof writeReport>(async () => 512),
}));
vi.mock("@/utils/reports/storage", () => ({ refreshReports: vi.fn<(hash: string) => void>() }));
vi.mock("@/utils/reports/archive", () => ({
    reportIndex: async () => new Map(),
    checked: (r: { data: unknown }) => r.data,
    indexReport: vi.fn<typeof indexReport>(),
}));
vi.mock("@/bindings", () => ({
    commands: {
        reportInventory: async () => ({ data: [] }),
        memorySize: async () => 16384,
        analysisGames: async () => ({
            data: ["new", "old"].map((hash) => ({
                hash,
                site: hash,
                line: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1\ne2e4 e7e5",
            })),
        }),
        analyzeGame: vi.fn<
            (...args: Parameters<typeof commands.analyzeGame>) => Promise<{ data: unknown[] }>
        >(async () => ({
            data: [30, 10, 20].map((value) => ({
                best: [{ score: { value: { type: "cp", value } }, uciMoves: [], sanMoves: [] }],
            })),
        })),
        cancelAnalysis: vi.fn<typeof commands.cancelAnalysis>(),
    },
}));
function Worker() {
    useAnalysisQueue();
    return null;
}
test("the queue runs on battery power, archives both games and only writes the latest details", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const store = getDefaultStore();
    const initial = store.get(analysisSettingsAtom);
    const root = createRoot(document.createElement("div"));
    try {
        store.set(analysisSettingsAtom, { ...initial, enabled: true, keep: 1 });
        await act(async () => {
            root.render(createElement(Worker));
        });
        expect(store.get(analysisProgressAtom)).toMatchObject({
            status: "done",
            bytes: 512,
            coverage: { "chesscom:player": { done: 2, total: 2 } },
        });
        expect(commands.analyzeGame).toHaveBeenCalledTimes(2);
        expect(vi.mocked(commands.analyzeGame).mock.calls[0][3].earlyStop).toBe(true);
        expect(indexReport).toHaveBeenCalledTimes(2);
        expect(writeReport).toHaveBeenCalledTimes(1);
        expect(vi.mocked(writeReport).mock.calls[0][0].gameHash).toBe("new");
    } finally {
        await act(async () => root.unmount());
        store.set(analysisSettingsAtom, initial);
        vi.unstubAllGlobals();
    }
});

test("one-off analysis uses the selected resources sequentially without enabling future syncs", async () => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const cores = vi.spyOn(navigator, "hardwareConcurrency", "get").mockReturnValue(10);
    const store = getDefaultStore();
    const initial = store.get(analysisSettingsAtom);
    const initialResources = store.get(queueResourcesAtom);
    const root = createRoot(document.createElement("div"));
    try {
        expect(initial.enabled).toBe(false);
        store.set(analysisSettingsAtom, initial);
        store.set(queueResourcesAtom, { threads: 8, hashMb: 512 });
        await act(async () => {
            root.render(createElement(Worker));
        });
        expect(store.get(analysisProgressAtom)).toMatchObject({ status: "idle", pending: 2 });
        expect(commands.analyzeGame).not.toHaveBeenCalled();
        await act(async () => {
            store.set(batchAtom, "all");
        });
        expect(commands.analyzeGame).toHaveBeenCalledTimes(2);
        expect(vi.mocked(commands.analyzeGame).mock.calls[0][4]).toEqual([
            { name: "Threads", value: "8" },
            { name: "Hash", value: "512" },
        ]);
        expect(vi.mocked(indexReport).mock.invocationCallOrder[0]).toBeLessThan(
            vi.mocked(commands.analyzeGame).mock.invocationCallOrder[1],
        );
        expect(store.get(batchAtom)).toBeNull();
        expect(store.get(analysisSettingsAtom).enabled).toBe(false);
        await act(async () => {
            window.dispatchEvent(new Event("analysis-refresh"));
        });
        expect(commands.analyzeGame).toHaveBeenCalledTimes(2);
    } finally {
        await act(async () => root.unmount());
        store.set(batchAtom, null);
        store.set(analysisSettingsAtom, initial);
        store.set(queueResourcesAtom, initialResources);
        cores.mockRestore();
        vi.unstubAllGlobals();
    }
});

test("turning automatic analysis on while a one-off batch runs keeps analyzing", async () => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const store = getDefaultStore();
    const initial = store.get(analysisSettingsAtom);
    const root = createRoot(document.createElement("div"));
    // The first analysis hangs until it is cancelled, like the engine does.
    let release: ((v: { status: string; error: string }) => void) | undefined;
    vi.mocked(commands.analyzeGame).mockImplementationOnce(
        () => new Promise((resolve) => (release = resolve as never)) as never,
    );
    vi.mocked(commands.cancelAnalysis).mockImplementation(async () => {
        release?.({ status: "error", error: "AnalysisCancelled" });
        return { status: "ok", data: null } as never;
    });
    try {
        store.set(analysisSettingsAtom, initial);
        await act(async () => {
            root.render(createElement(Worker));
        });
        await act(async () => {
            store.set(batchAtom, "all");
        });
        expect(store.get(analysisProgressAtom).status).toBe("running");
        await act(async () => {
            store.set(analysisSettingsAtom, { ...initial, enabled: true });
            store.set(batchAtom, null);
        });
        await act(async () => new Promise((r) => setTimeout(r, 20)));
        expect(store.get(analysisProgressAtom).status).toBe("done");
        expect(indexReport).toHaveBeenCalledTimes(2);
    } finally {
        await act(async () => root.unmount());
        store.set(batchAtom, null);
        store.set(analysisSettingsAtom, initial);
        vi.mocked(commands.cancelAnalysis).mockReset();
        vi.unstubAllGlobals();
    }
});

test("resuming a paused one-off run picks up games synced meanwhile, newest first", async () => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const store = getDefaultStore();
    const initial = store.get(analysisSettingsAtom);
    const root = createRoot(document.createElement("div"));
    const original = commands.analysisGames;
    try {
        store.set(queuePausedAtom, true);
        store.set(batchAtom, "all");
        await act(async () => {
            root.render(createElement(Worker));
        });
        expect(commands.analyzeGame).not.toHaveBeenCalled();
        const synced = (await original("", "")) as { data: AnalysisGame[] };
        commands.analysisGames = async () =>
            ({
                ...synced,
                data: [
                    { ...synced.data[0], hash: "played-now", site: "played-now" },
                    ...synced.data!,
                ],
            }) as never;
        await act(async () => {
            store.set(queuePausedAtom, false);
        });
        expect(vi.mocked(indexReport).mock.calls.map(([r]) => r.gameHash)).toEqual([
            "played-now",
            "new",
            "old",
        ]);
        expect(store.get(batchAtom)).toBeNull();
    } finally {
        await act(async () => root.unmount());
        commands.analysisGames = original;
        store.set(batchAtom, null);
        store.set(queuePausedAtom, false);
        store.set(analysisSettingsAtom, initial);
        vi.unstubAllGlobals();
    }
});

test("thread and cache requests respect the machine limits", () => {
    const limits = resourceLimits(8192, 6);
    expect(engineResources({ threads: 8, hashMb: 8192 }, limits)).toEqual({
        threads: 6,
        hashMb: 4096,
    });
    expect(engineResources({ threads: 0, hashMb: -1 }, limits)).toEqual({ threads: 1, hashMb: 64 });
});
