import { fetch } from "@tauri-apps/plugin-http";
import { extractNotes } from "./releaseNotes";

export { extractNotes, withNotes } from "./releaseNotes";

/** Version the user last saw the notes for (or was on when this was introduced). */
export const SEEN_KEY = "whats-new-seen";
/** Written by every earlier version once an account is added: the app ran before. */
const EARLIER_RUN_KEYS = ["sessions", "account-analysis-v1", "tilt-overrides-v1"];
/** Release body of an update, saved right before installing it. */
export const PENDING_KEY = "whats-new-pending";

/** "missing": the release has no notes; null: GitHub could not be reached. */
export async function fetchNotes(version: string): Promise<string | "missing" | null> {
    try {
        const response = await fetch(
            `https://api.github.com/repos/7-Studios/cookieboard/releases/tags/v${version}`,
            { headers: { Accept: "application/vnd.github+json" } },
        );
        if (response.status === 404) return "missing";
        if (!response.ok) return null;
        const { body } = (await response.json()) as { body?: string };
        return extractNotes(body) ?? "missing";
    } catch {
        return null;
    }
}

export function savePendingNotes(version: string, body: string | undefined) {
    if (extractNotes(body)) localStorage.setItem(PENDING_KEY, JSON.stringify({ version, body }));
}

/**
 * What to show on launch: nothing on a fresh install (only remembers the
 * version), the notes of the new version once after an update. An update
 * from a version without this window has no seen version, but leaves data.
 */
export async function notesOnLaunch(
    version: string,
    storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = localStorage,
    load: (version: string) => Promise<string | "missing" | null> = fetchNotes,
): Promise<string | null> {
    const seen = storage.getItem(SEEN_KEY);
    if (seen === null && !EARLIER_RUN_KEYS.some((key) => storage.getItem(key) !== null)) {
        storage.setItem(SEEN_KEY, version);
        return null;
    }
    if (seen === version) return null;
    let notes: string | "missing" | null = null;
    try {
        const pending = JSON.parse(storage.getItem(PENDING_KEY) ?? "null") as {
            version: string;
            body: string;
        } | null;
        if (pending?.version === version) notes = extractNotes(pending.body);
    } catch {
        // A damaged entry is ignored.
    }
    notes ??= await load(version);
    // Offline: try again on the next launch.
    if (notes === null) return null;
    storage.removeItem(PENDING_KEY);
    if (notes === "missing") {
        storage.setItem(SEEN_KEY, version);
        return null;
    }
    return notes;
}
