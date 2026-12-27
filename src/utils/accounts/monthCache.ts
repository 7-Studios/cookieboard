/**
 * Finished months of public Chess.com games, already filtered. They never change, so each is
 * downloaded once. Kept in the webview's own database, apart from the synced accounts.
 */
const DB = "opponent-months";
const STORE = "months";
/** Months not used for this long are removed. */
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;

interface Entry {
    pgns: string[];
    used: number;
}

let opening: Promise<IDBDatabase | null> | undefined;

function database() {
    opening ??= new Promise((resolve) => {
        if (typeof indexedDB === "undefined") return resolve(null);
        const request = indexedDB.open(DB, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onerror = () => resolve(null);
        request.onsuccess = () => {
            resolve(request.result);
            prune(request.result);
        };
    });
    return opening;
}

function prune(db: IDBDatabase) {
    const cursor = db.transaction(STORE, "readwrite").objectStore(STORE).openCursor();
    cursor.onsuccess = () => {
        const at = cursor.result;
        if (!at) return;
        if (Date.now() - (at.value as Entry).used > KEEP_MS) at.delete();
        at.continue();
    };
}

/** Null when the month is not stored, or the database does not work. */
export async function readMonth(key: string): Promise<string[] | null> {
    const db = await database();
    if (!db) return null;
    return new Promise((resolve) => {
        const store = db.transaction(STORE, "readwrite").objectStore(STORE);
        const request = store.get(key);
        request.onerror = () => resolve(null);
        request.onsuccess = () => {
            const entry = request.result as Entry | undefined;
            if (!entry) return resolve(null);
            store.put({ ...entry, used: Date.now() }, key);
            resolve(entry.pgns);
        };
    });
}

export async function writeMonth(key: string, pgns: string[]) {
    const db = await database();
    db?.transaction(STORE, "readwrite")
        .objectStore(STORE)
        .put({ pgns, used: Date.now() } satisfies Entry, key);
}
