/**
 * Settings copied from En Croissant (see src-tauri/src/migration.rs) can hold
 * absolute paths into the old `org.encroissant.app` folder: the reference
 * database, custom folders, the open database, recent files. After the data
 * folder is copied, those paths should point at CookieBoard's own copy.
 */

export const LEGACY_IDENTIFIER = "org.encroissant.app";
const DONE_KEY = "cookieboard-legacy-paths-migrated";

type KeyValueStorage = Pick<Storage, "length" | "key" | "getItem" | "setItem">;

/** Path separators as stored: raw, and inside JSON strings (backslashes doubled). */
function variants(path: string): string[] {
    const json = JSON.stringify(path).slice(1, -1);
    return json === path ? [path] : [json, path];
}

/** The old folder next to `newDir` (same parent, legacy identifier). */
export function legacyDirFor(newDir: string): string | null {
    const match = newDir.match(/^(.*[\\/])[^\\/]+[\\/]?$/);
    return match ? match[1] + LEGACY_IDENTIFIER : null;
}

/**
 * Replaces `legacyDir` with `newDir` in every stored value. Returns the keys
 * that changed.
 */
export function rewriteLegacyPaths(
    storage: KeyValueStorage,
    legacyDir: string,
    newDir: string,
): string[] {
    const pairs = variants(legacyDir).map((from, i) => [from, variants(newDir)[i] ?? newDir]);
    const changed: string[] = [];
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key === null || key === DONE_KEY) continue;
        const value = storage.getItem(key);
        if (value === null) continue;
        let next = value;
        for (const [from, to] of pairs) next = next.split(from).join(to);
        if (next !== value) {
            storage.setItem(key, next);
            changed.push(key);
        }
    }
    return changed;
}

/**
 * Runs once per install. Resolves to true when settings changed and the app
 * should reload so atoms read the new values.
 */
export async function migrateLegacyPaths(
    storage: KeyValueStorage,
    getAppDataDir: () => Promise<string>,
): Promise<boolean> {
    if (storage.getItem(DONE_KEY)) return false;
    const newDir = await getAppDataDir();
    const legacyDir = legacyDirFor(newDir);
    const changed = legacyDir ? rewriteLegacyPaths(storage, legacyDir, newDir) : [];
    storage.setItem(DONE_KEY, "1");
    return changed.length > 0;
}
