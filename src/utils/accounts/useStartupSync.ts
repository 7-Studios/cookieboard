import { atom, useAtomValue, useSetAtom } from "jotai";
import { useEffect } from "react";
import { info, warn } from "@tauri-apps/plugin-log";
import type { DatabaseInfo } from "@/bindings";
import { sessionsAtom, storedDatabasesDirAtom } from "@/state/atoms";
import { getDatabases } from "@/utils/db";
import type { Session } from "@/utils/session";
import { accountSyncKey } from "./syncSettings";
import { useAccountSync } from "./useAccountSync";

/** Accounts (by `accountSyncKey`) that the startup sync is downloading right now. */
export const startupSyncingAtom = atom<string[]>([]);

export interface StartupAccount {
    type: "lichess" | "chesscom";
    title: string;
    token?: string;
    total?: number;
}

export function startupAccounts(sessions: Session[]): StartupAccount[] {
    return sessions.flatMap((s): StartupAccount[] => {
        if (s.lichess?.account) {
            const perfs = s.lichess.account.perfs;
            const total = (
                ["ultraBullet", "bullet", "blitz", "rapid", "classical", "correspondence"] as const
            ).reduce((sum, speed) => sum + (perfs?.[speed]?.games ?? 0), 0);
            return [
                {
                    type: "lichess",
                    title: s.lichess.account.username,
                    token: s.lichess.accessToken,
                    total,
                },
            ];
        }
        if (s.chessCom?.username) return [{ type: "chesscom", title: s.chessCom.username }];
        return [];
    });
}

/** Linked accounts whose games were never downloaded, so they have no database yet. */
export function accountsWithoutGames(
    sessions: Session[],
    databases: DatabaseInfo[],
): StartupAccount[] {
    const stored = new Set(
        databases.filter((d) => d.type === "success").map((d) => d.filename.toLowerCase()),
    );
    return startupAccounts(sessions).filter(
        ({ title, type }) => !stored.has(`${title}_${type}.duckdb`.toLowerCase()),
    );
}

// Once per app launch, also across remounts of the root layout.
let started = false;

/**
 * Fetches new games for every account once when the app opens, with the same
 * rules as the Sync button. Accounts never synced by hand are skipped, so the
 * first (possibly large) download stays a choice.
 */
export function useStartupSync() {
    const sessions = useAtomValue(sessionsAtom);
    const dir = useAtomValue(storedDatabasesDirAtom);
    const setSyncing = useSetAtom(startupSyncingAtom);
    const syncAccount = useAccountSync();

    useEffect(() => {
        if (started || !dir || !sessions.length) return;
        started = true;
        void (async () => {
            const databases = await getDatabases();
            for (const account of startupAccounts(sessions)) {
                const database =
                    databases.find(
                        (db) =>
                            db.type === "success" &&
                            db.filename === `${account.title}_${account.type}.duckdb`,
                    ) ?? null;
                if (!database) continue;
                const key = accountSyncKey(account.type, account.title);
                setSyncing((prev) => [...prev, key]);
                try {
                    info(`startup sync of ${account.type} ${account.title}`);
                    await syncAccount({ ...account, database, quiet: true });
                } catch (e) {
                    warn(`startup sync of ${account.title} failed: ${e}`);
                } finally {
                    setSyncing((prev) => prev.filter((k) => k !== key));
                }
            }
        })();
    }, [dir, sessions, setSyncing, syncAccount]);
}
