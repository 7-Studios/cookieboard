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
};
export const analysisProgressAtom = atom<QueueState>({ status: "loading", coverage: {}, bytes: 0 });

// Keep one-off batches independent of the policy for subsequent syncs.
export const batchAtom = atomWithStorage<"all" | string[] | null>(
    "account-analysis-batch",
    null,
    undefined,
    { getOnInit: true },
);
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
