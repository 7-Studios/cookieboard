import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";

export const foregroundReportsAtom = atom(0);
export const analysisSettingsAtom = atomWithStorage(
    "account-analysis-v1",
    {
        enabled: false,
        ms: 3000,
        keep: 1000 as number | null,
        // Most recent games per account that coverage and the queue include (null = all).
        window: 100 as number | null,
        compress: true,
    },
    undefined,
    { getOnInit: true },
);
export type QueueState = {
    status: "idle" | "paused" | "busy" | "engine" | "loading" | "running" | "done" | "error";
    coverage: Record<string, { done: number; total: number }>;
    bytes: number;
    pending?: number;
    error?: string;
    // The game Stockfish is analyzing right now, so its open board can show the run.
    current?: string;
};
export const analysisProgressAtom = atom<QueueState>({ status: "loading", coverage: {}, bytes: 0 });
/** Progress id of the queue's Stockfish run. */
export const queueProgressId = "account-background";
// Full main-line hash of the game in the open board tab. The queue analyzes that game
// even while the board is open, so its report appears there without leaving the game.
export const openGameAtom = atom<string | null>(null);
// The last game the queue saved a report for, so an open board can show it right away.
export const queueSavedAtom = atom<{ hash: string; at: number } | null>(null);

// "Analyze all" is a one-off run, independent of the automatic analysis setting. It lasts
// until the app closes: a batch saved across restarts kept Stockfish running on every
// launch (and on every new game) with automatic analysis switched off.
export const batchAtom = atom<"all" | string[] | null>(null);
// Drop the batch earlier versions saved.
try {
    localStorage.removeItem("account-analysis-batch");
} catch {
    // No storage (tests): nothing saved.
}
// Pausing lasts until the app closes or a new game is synced: a pause saved across
// restarts left new games unanalyzed with automatic analysis on.
export const queuePausedAtom = atom(false);
export const queueResourcesAtom = atomWithStorage(
    "account-analysis-resources",
    { threads: 1, hashMb: 64 },
    undefined,
    { getOnInit: true },
);

export function resourceLimits(memoryMb: number, cores = navigator.hardwareConcurrency) {
    return {
        threads: Math.max(1, Math.floor(cores || 1)),
        hashMb: Math.max(1, Math.floor((memoryMb || 128) / 2)),
    };
}

export function engineResources(
    request: { threads: number; hashMb: number },
    limits: ReturnType<typeof resourceLimits>,
) {
    const clamp = (v: number, max: number, fallback: number) =>
        Math.min(max, Number.isSafeInteger(v) && v > 0 ? v : fallback);
    return {
        threads: clamp(request.threads, limits.threads, 1),
        hashMb: clamp(request.hashMb, limits.hashMb, 64),
    };
}
