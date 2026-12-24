import type { AsyncStringStorage } from "jotai/vanilla/utils/atomWithStorage";
import stockfish from "@/data/stockfish.json";
import type { Engine, EngineSettings, LocalEngine } from "./engines";

export const BUNDLED_ENGINE_ID = "bundled-stockfish";
const ADDED_KEY = "cookieboard-bundled-engine-added";

/** 512 MB and 4 threads, or 2 on computers with few cores. */
export function bundledEngineSettings(cores = navigator.hardwareConcurrency): EngineSettings {
    return [
        { name: "MultiPV", value: 1 },
        { name: "Threads", value: cores >= 8 ? 4 : Math.min(2, cores) },
        { name: "Hash", value: 512 },
    ];
}

function newBundledEngine(path: string): LocalEngine {
    return {
        type: "local",
        id: BUNDLED_ENGINE_ID,
        bundled: true,
        name: "Stockfish",
        version: stockfish.version,
        path,
        elo: stockfish.elo,
        loaded: true,
        settings: bundledEngineSettings(),
    };
}

/**
 * The engine list with the Stockfish that ships with the app. Entries that
 * already use it follow the installed file, which changes with app updates (and
 * with the app's folder). With `add`, it is added unless there is a Stockfish.
 * Returns the same array when nothing changes.
 */
export function withBundledEngine(engines: Engine[], path: string, add: boolean): Engine[] {
    const { version, elo } = stockfish;
    let changed = false;
    const next = engines.map((engine) => {
        if (engine.type !== "local" || !engine.bundled) return engine;
        if (engine.path === path && engine.version === version) return engine;
        changed = true;
        return { ...engine, path, version, elo };
    });
    const hasStockfish = next.some(
        (engine) =>
            engine.type === "local" &&
            (engine.bundled || /stockfish/i.test(`${engine.name} ${engine.path}`)),
    );
    if (add && !hasStockfish) {
        next.unshift(newBundledEngine(path));
        changed = true;
    }
    return changed ? next : engines;
}

/**
 * Wraps the storage of the engine list so every read already has the bundled
 * Stockfish. It is offered once per engines folder: removing it is final.
 */
export function withBundledEngineStorage(
    storage: AsyncStringStorage,
    getPath: () => Promise<string | null>,
    flags: Pick<Storage, "getItem" | "setItem"> = localStorage,
): AsyncStringStorage {
    return {
        ...storage,
        async getItem(key) {
            const stored = await storage.getItem(key);
            try {
                const path = await getPath();
                if (!path) return stored;
                const engines = stored === null ? [] : JSON.parse(stored);
                if (!Array.isArray(engines)) return stored;

                const add = stored === null || !flags.getItem(ADDED_KEY);
                const next = withBundledEngine(engines, path, add);
                if (next !== engines) {
                    const value = JSON.stringify(next, null, 4);
                    await storage.setItem(key, value);
                    flags.setItem(ADDED_KEY, "1");
                    return value;
                }
                if (add) flags.setItem(ADDED_KEY, "1");
            } catch {
                // Keep the user's list as it is.
            }
            return stored;
        },
    };
}
