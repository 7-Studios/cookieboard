/**
 * Renamed bundled packs: the sound pack "neo" is now "Default" and the piece pack
 * "neo" is now "Neo". Saved choices are rewritten once so the selection survives.
 */
const RENAMES: Record<string, Record<string, string>> = {
    "sound-collection": { "pack:neo": "pack:Default" },
    "piece-set": { "pack:neo": "pack:Neo" },
};

type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

/** Returns the keys that changed. */
export function migratePackIds(storage: KeyValueStorage): string[] {
    const changed: string[] = [];
    for (const [key, map] of Object.entries(RENAMES)) {
        const raw = storage.getItem(key);
        if (raw === null) continue;
        let value: unknown;
        try {
            value = JSON.parse(raw);
        } catch {
            continue;
        }
        if (typeof value === "string" && map[value]) {
            storage.setItem(key, JSON.stringify(map[value]));
            changed.push(key);
        }
    }
    return changed;
}
