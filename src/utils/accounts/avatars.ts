import {
    BaseDirectory,
    exists,
    mkdir,
    readFile,
    readTextFile,
    remove,
    writeFile,
    writeTextFile,
} from "@tauri-apps/plugin-fs";
import { fetch } from "@tauri-apps/plugin-http";
import { warn } from "@tauri-apps/plugin-log";
import useSWR from "swr";
import { apiHeaders } from "@/utils/http";
import {
    type AvatarIndex,
    avatarExtension,
    avatarKey,
    isFresh,
    orphanAvatars,
} from "./avatarCache";

/**
 * chess.com avatars cached in `<app data>/avatars/` (one image per player plus
 * index.json) and in memory. Lichess has no avatars, so its players keep the
 * default silhouette.
 */

const DIR = "avatars";
const INDEX = `${DIR}/index.json`;
const opts = { baseDir: BaseDirectory.AppData };

let indexPromise: Promise<AvatarIndex> | null = null;
const blobUrls = new Map<string, string | null>();

async function loadIndex(): Promise<AvatarIndex> {
    if (!indexPromise) {
        indexPromise = (async () => {
            try {
                if (!(await exists(INDEX, opts))) return {};
                return JSON.parse(await readTextFile(INDEX, opts)) as AvatarIndex;
            } catch {
                return {};
            }
        })();
    }
    return indexPromise;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function saveIndexSoon(index: AvatarIndex) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
        try {
            await mkdir(DIR, { ...opts, recursive: true });
            await writeTextFile(INDEX, JSON.stringify(index), opts);
        } catch (e) {
            warn(`Could not save the avatar index: ${e}`);
        }
    }, 300);
}

// At most 3 requests at a time, spaced out a little for chess.com's rate limit.
const MAX_CONCURRENT = 3;
let running = 0;
const queue: (() => void)[] = [];
async function limited<T>(task: () => Promise<T>): Promise<T> {
    if (running >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
    running++;
    try {
        return await task();
    } finally {
        await new Promise((r) => setTimeout(r, 120));
        running--;
        queue.shift()?.();
    }
}

const inFlight = new Map<string, Promise<void>>();

/** Fetches the avatar from chess.com into the cache (forced, or when stale). */
async function refresh(username: string, force: boolean): Promise<void> {
    const key = avatarKey(username);
    const index = await loadIndex();
    if (!force && isFresh(index[key], Date.now())) return;
    const pending = inFlight.get(key);
    if (pending) return pending;
    const job = limited(async () => {
        try {
            const res = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(key)}`, {
                headers: apiHeaders(),
            });
            if (!res.ok) {
                // Unknown player (404) or rate limited: remember "no avatar" for the TTL
                // only on 404, retry later otherwise.
                if (res.status === 404)
                    index[key] = { file: null, url: null, fetchedAt: Date.now() };
                return;
            }
            const url = ((await res.json()) as { avatar?: string }).avatar ?? null;
            const previous = index[key];
            if (url && (previous?.url !== url || !previous.file)) {
                const img = await fetch(url);
                if (!img.ok) return;
                const file = `${key}.${avatarExtension(url)}`;
                await mkdir(DIR, { ...opts, recursive: true });
                await writeFile(`${DIR}/${file}`, new Uint8Array(await img.arrayBuffer()), opts);
                if (previous?.file && previous.file !== file) {
                    await remove(`${DIR}/${previous.file}`, opts).catch(() => {});
                }
                index[key] = { file, url, fetchedAt: Date.now() };
            } else if (!url) {
                if (previous?.file) await remove(`${DIR}/${previous.file}`, opts).catch(() => {});
                index[key] = { file: null, url: null, fetchedAt: Date.now() };
            } else {
                index[key] = { ...previous, fetchedAt: Date.now() };
            }
            blobUrls.delete(key);
            saveIndexSoon(index);
        } catch (e) {
            warn(`Avatar for ${key} failed: ${e}`);
        }
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, job);
    return job;
}

/** Object URL of a cached avatar, fetching it first if needed (null: no avatar). */
export async function getAvatarUrl(username: string): Promise<string | null> {
    const key = avatarKey(username);
    if (blobUrls.has(key)) return blobUrls.get(key)!;
    await refresh(key, false);
    const entry = (await loadIndex())[key];
    let url: string | null = null;
    if (entry?.file) {
        try {
            const bytes = await readFile(`${DIR}/${entry.file}`, opts);
            url = URL.createObjectURL(new Blob([bytes]));
        } catch {
            url = null;
        }
    }
    blobUrls.set(key, url);
    return url;
}

/** Avatar of a chess.com player (null while loading, without one, or for other sites). */
export function useAvatar(username: string | null | undefined, chessCom: boolean) {
    const { data } = useSWR(
        chessCom && username ? ["avatar", avatarKey(username)] : null,
        () => getAvatarUrl(username!),
        { revalidateOnFocus: false, revalidateIfStale: false },
    );
    return data ?? null;
}

/**
 * After a sync: refetch the owner's avatar (even if fresh), fetch new players'
 * avatars, and delete avatars of players left in no account database game.
 */
export async function syncAvatars(params: {
    owner: string;
    playersInThisAccount: string[];
    playersInAllAccounts: string[];
    owners: string[];
}): Promise<{ fetched: number; removed: number }> {
    await refresh(params.owner, true);
    blobUrls.delete(avatarKey(params.owner));
    const unique = [...new Set(params.playersInThisAccount.map(avatarKey))];
    const index = await loadIndex();
    const missing = unique.filter((u) => !isFresh(index[u], Date.now()));
    await Promise.all(missing.map((u) => refresh(u, false)));

    let removed = 0;
    for (const user of orphanAvatars(index, params.playersInAllAccounts, params.owners)) {
        const file = index[user]?.file;
        if (file) await remove(`${DIR}/${file}`, opts).catch(() => {});
        delete index[user];
        blobUrls.delete(user);
        removed++;
    }
    saveIndexSoon(index);
    return { fetched: missing.length, removed };
}
