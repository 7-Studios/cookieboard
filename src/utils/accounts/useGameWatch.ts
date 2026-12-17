import { fetch } from "@tauri-apps/plugin-http";
import { info, warn } from "@tauri-apps/plugin-log";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { useEffect, useRef } from "react";
import { databaseConversionStateAtom, sessionsAtom, storedDatabasesDirAtom } from "@/state/atoms";
import { getDatabases } from "@/utils/db";
import { apiHeaders } from "@/utils/http";
import { queuePausedAtom } from "./analysisSettings";
import { accountSyncKey } from "./syncSettings";
import { useAccountSync } from "./useAccountSync";
import { startupAccounts, startupSyncingAtom, type StartupAccount } from "./useStartupSync";

/** How often the app looks for a game the player just finished. */
export const WATCH_INTERVAL_MS = 60_000;
const MAX_DELAY_MS = 15 * 60_000;

/** Delay before the next check: doubles after each failure, longer when rate limited. */
export function nextDelay(failures: number, limited = false) {
    if (limited) return Math.max(5 * 60_000, WATCH_INTERVAL_MS * 2 ** failures);
    return Math.min(MAX_DELAY_MS, WATCH_INTERVAL_MS * 2 ** failures);
}

/** Newest finished game of an account: an id and when it ended (ms). */
export type Latest = { id: string; at: number } | null;
type Probe = { latest: Latest; etag?: string; unchanged?: boolean };

class RateLimited extends Error {}

/** chess.com: the current month's archive, revalidated with its ETag (304 when nothing changed). */
async function chessComLatest(user: string, etag?: string): Promise<Probe> {
    const now = new Date();
    const month = String(now.getUTCMonth() + 1).padStart(2, "0");
    const url = `https://api.chess.com/pub/player/${user.toLowerCase()}/games/${now.getUTCFullYear()}/${month}`;
    const response = await fetch(url, {
        headers: apiHeaders(etag ? { "If-None-Match": etag } : undefined),
    });
    if (response.status === 304) return { latest: null, etag, unchanged: true };
    if (response.status === 429) throw new RateLimited();
    if (response.status === 404) return { latest: null };
    if (!response.ok) throw new Error(`chess.com ${response.status}`);
    const { games = [] } = (await response.json()) as {
        games?: { url: string; end_time: number }[];
    };
    const last = games.reduce<(typeof games)[number] | null>(
        (best, g) => (!best || g.end_time > best.end_time ? g : best),
        null,
    );
    return {
        latest: last ? { id: last.url, at: last.end_time * 1000 } : null,
        etag: response.headers.get("etag") ?? undefined,
    };
}

/** Lichess: the account's most recent finished game (one short NDJSON line). */
async function lichessLatest(user: string, token?: string): Promise<Probe> {
    const response = await fetch(
        `https://lichess.org/api/games/user/${user}?max=1&moves=false&tags=false&opening=false&rated=true&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence`,
        {
            headers: apiHeaders({
                Accept: "application/x-ndjson",
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            }),
        },
    );
    if (response.status === 429) throw new RateLimited();
    if (!response.ok) throw new Error(`lichess ${response.status}`);
    const line = (await response.text()).trim().split("\n")[0];
    if (!line) return { latest: null };
    const game = JSON.parse(line) as { id: string; lastMoveAt?: number; createdAt?: number };
    return { latest: { id: game.id, at: game.lastMoveAt ?? game.createdAt ?? 0 } };
}

/** Whether `latest` is a game finished after the one seen before. */
export function isNewGame(seen: Latest | undefined, latest: Latest) {
    if (seen === undefined || !latest) return false;
    return !seen || (latest.id !== seen.id && latest.at >= seen.at);
}

let watching = false;

/**
 * While the app is open, checks every minute whether a linked account finished
 * a new game and syncs it. The analysis queue then reports it when automatic
 * analysis is on. The first check of each account only records its newest
 * game (the sync on app open covers anything older).
 */
export function useGameWatch() {
    const sessions = useAtomValue(sessionsAtom);
    const dir = useAtomValue(storedDatabasesDirAtom);
    const setSyncing = useSetAtom(startupSyncingAtom);
    const store = useStore();
    const syncAccount = useAccountSync();
    // The sync function changes on every render; the timer must not restart with it.
    const sync = useRef(syncAccount);
    useEffect(() => {
        sync.current = syncAccount;
    });
    const linked = sessions.length > 0;

    useEffect(() => {
        if (watching || !dir || !linked) return;
        watching = true;
        const seen = new Map<string, Latest>();
        const etags = new Map<string, string>();
        let failures = 0;
        let timer: ReturnType<typeof setTimeout>;
        let stopped = false;

        const check = async (account: StartupAccount) => {
            const key = accountSyncKey(account.type, account.title);
            const probe =
                account.type === "chesscom"
                    ? await chessComLatest(account.title, etags.get(key))
                    : await lichessLatest(account.title, account.token);
            if (probe.etag) etags.set(key, probe.etag);
            if (probe.unchanged) return;
            const before = seen.get(key);
            if (probe.latest || before === undefined) seen.set(key, probe.latest);
            if (!isNewGame(before, probe.latest)) return;
            const database =
                (await getDatabases()).find(
                    (db) =>
                        db.type === "success" &&
                        db.filename === `${account.title}_${account.type}.duckdb`,
                ) ?? null;
            if (!database) return;
            info(`new game of ${account.type} ${account.title}: syncing`);
            setSyncing((prev) => [...prev, key]);
            try {
                await sync.current({ ...account, database, quiet: true });
                // A new game is analyzed right away, even if the queue was paused.
                store.set(queuePausedAtom, false);
                window.dispatchEvent(new Event("analysis-refresh"));
            } finally {
                setSyncing((prev) => prev.filter((k) => k !== key));
            }
        };

        const tick = async () => {
            let limited = false;
            const busy =
                store.get(startupSyncingAtom).length > 0 ||
                store.get(databaseConversionStateAtom).inProgress;
            if (!busy) {
                try {
                    for (const account of startupAccounts(store.get(sessionsAtom))) {
                        if (stopped) return;
                        await check(account);
                    }
                    failures = 0;
                } catch (e) {
                    limited = e instanceof RateLimited;
                    failures = Math.min(failures + 1, 6);
                    warn(`game watch failed: ${limited ? "rate limited" : e}`);
                }
            }
            if (!stopped) timer = setTimeout(tick, nextDelay(failures, limited));
        };
        timer = setTimeout(tick, WATCH_INTERVAL_MS);
        return () => {
            stopped = true;
            watching = false;
            clearTimeout(timer);
        };
    }, [dir, linked, setSyncing, store]);
}
