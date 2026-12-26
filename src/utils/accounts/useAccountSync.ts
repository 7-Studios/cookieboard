import { mutate } from "swr";
import { notifications } from "@mantine/notifications";
import { basename, resolve } from "@tauri-apps/api/path";
import { info } from "@tauri-apps/plugin-log";
import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { commands, type DatabaseInfo, events } from "@/bindings";
import { databaseConversionStateAtom, sessionsAtom, storedDatabasesDirAtom } from "@/state/atoms";
import { downloadChessCom } from "@/utils/chess.com/api";
import { query_games } from "@/utils/db";
import { downloadLichess } from "@/utils/lichess/api";
import { unwrap } from "@/utils/unwrap";
import { refreshAccountStats } from "./refreshStats";
import { rememberTerminations } from "./terminations";
import { goesDeeper } from "./retention";
import { applyAccountRetention, dropStoredGames, syncAccountAvatars } from "./sync";
import { accountSyncKey, accountSyncSettingsAtom, DEFAULT_SYNC_SETTING } from "./syncSettings";

export interface AccountSyncParams {
    type: "lichess" | "chesscom";
    /** Account name (the database is `<title>_<type>.duckdb`). */
    title: string;
    database: DatabaseInfo | null;
    /** Total games of the account, when known (Lichess download size). */
    total?: number;
    token?: string;
    setProgress?: (progress: number | null) => void;
    /** Skip the pruning notice (automatic sync when the app opens). */
    quiet?: boolean;
}

const activeAccountSyncs = new Map<string, Promise<void>>();

/** Accounts (by `accountSyncKey`) downloading games right now, whoever started it. */
export const syncingAccountsAtom = atom<string[]>([]);

/**
 * Shows the games just stored on whatever screen is open. The sync can outlive the
 * screen that started it, so this can't depend on that screen: Games kept its list from
 * before the first download, without the new database, until the app was restarted.
 */
export function refreshGameViews() {
    return Promise.all([
        mutate("databases"),
        // Retention can replace games without changing the total count.
        mutate(
            (key) =>
                Array.isArray(key) && (key[0] === "accountStats" || key[0] === "home-db-viewer"),
        ),
    ]);
}

async function lastGameDate(file: string | null): Promise<number | null> {
    if (!file) return null;
    const games = await query_games(file, {
        options: { page: 1, pageSize: 1, sort: "date", direction: "desc", skipCount: false },
    });
    if (games.count! > 0 && games.data[0].date && games.data[0].time) {
        const [year, month, day] = games.data[0].date.split(".").map(Number);
        const [hour, minute, second] = games.data[0].time.split(":").map(Number);
        return Date.UTC(year, month - 1, day, hour, minute, second);
    }
    return null;
}

/**
 * Account sync (Accounts card and the Home database viewer): downloads the new
 * games, converts them into the account database, keeps the most recent games (as
 * many as the account's sync setting says, all by default) and the favorites, and
 * refreshes chess.com avatars.
 */
export function useAccountSync() {
    const { t } = useTranslation();
    const databaseDir = useAtomValue(storedDatabasesDirAtom);
    const setConversionState = useSetAtom(databaseConversionStateAtom);
    const [settings, setSettings] = useAtom(accountSyncSettingsAtom);
    const setSessions = useSetAtom(sessionsAtom);
    const setSyncing = useSetAtom(syncingAccountsAtom);

    async function runSync({
        type,
        title,
        database,
        total,
        token,
        setProgress,
        quiet,
    }: AccountSyncParams): Promise<void> {
        const settingKey = accountSyncKey(type, title);
        const { keep, fetched } = settings[settingKey] ?? DEFAULT_SYNC_SETTING;
        const last = await lastGameDate(database?.type === "success" ? database.file : null);
        // The limit grew past what was fetched before: fetch the newest `keep`
        // games again (the ones already stored are dropped before converting).
        const deeper = last !== null && goesDeeper(keep, fetched);
        const since = deeper ? null : last;
        const downloaded = database?.type === "success" ? database.game_count : 0;
        const pgn = await resolve(databaseDir, `${title}_${type}.pgn`);
        if (type === "lichess") {
            const known = total ?? downloaded + (keep ?? 0);
            await downloadLichess(
                title,
                since,
                since
                    ? Math.max(0, known - downloaded)
                    : keep === null
                      ? known
                      : Math.min(known, keep),
                setProgress ?? (() => {}),
                token,
                keep,
            );
        } else {
            await rememberTerminations(pgn).catch(console.warn);
            await downloadChessCom(title, since, keep);
            await rememberTerminations(pgn).catch(console.warn);
        }
        const dbPath = pgn.replace(".pgn", ".duckdb");
        if (deeper) {
            const fresh = await dropStoredGames(pgn, dbPath);
            info(`deeper sync of ${dbPath} (keep ${keep ?? "all"}): ${fresh} games not stored yet`);
        }
        try {
            info(`converting ${pgn} ${since}`);
            setConversionState((prev) => ({
                ...prev,
                inProgress: true,
                targetDatabasePath: dbPath,
                targetDatabaseTitle: title + (type === "lichess" ? " Lichess" : " Chess.com"),
                sourceFileName: null,
            }));
            const sourceFileName = await basename(pgn);
            setConversionState((prev) => ({ ...prev, sourceFileName }));
            unwrap(
                await commands.convertPgn(
                    [pgn],
                    dbPath,
                    since ? since / 1000 : null,
                    title + (type === "lichess" ? " Lichess" : " Chess.com"),
                    null,
                ),
            );
            await commands.deleteEmptyGames(dbPath);
            // Keep the most recent games and the favorites (see utils/accounts).
            const result = await applyAccountRetention(dbPath, keep);
            setSettings((prev) => ({ ...prev, [settingKey]: { keep, fetched: keep } }));
            events.progressEvent.emit({ id: `${type}_${title}`, progress: 100, finished: true });
            await refreshGameViews();
            // Ratings and record on the Accounts card follow the games.
            refreshAccountStats(type, title, token)
                .then((update) => update && setSessions(update))
                .catch((e) => console.error(e));
            if (type === "chesscom") {
                syncAccountAvatars(dbPath, title).catch((e) => console.error(e));
            }
            // chess.com publishes a finished game in its monthly archive a few minutes late.
            if (!quiet && type === "chesscom" && last !== null && !deeper) {
                const newest = await lastGameDate(dbPath);
                if (newest === last) {
                    notifications.show({
                        title: t("Home.Accounts.NoNewGames"),
                        message: t("Home.Accounts.NoNewGamesChessCom"),
                    });
                }
            }
            if (result.removed > 0 && !quiet) {
                notifications.show({
                    title: t("Home.Accounts.SyncDone"),
                    message: t("Home.Accounts.SyncPruned", {
                        kept: result.kept,
                        removed: result.removed,
                    }),
                });
            }
        } finally {
            setConversionState((prev) => ({
                ...prev,
                inProgress: false,
                totalGames: 0,
                elapsedSeconds: 0,
                targetDatabasePath: null,
                targetDatabaseTitle: null,
                sourceFileName: null,
            }));
        }
    }

    return function syncAccount(params: AccountSyncParams): Promise<void> {
        const key = accountSyncKey(params.type, params.title);
        const active = activeAccountSyncs.get(key);
        if (active) return active;

        const pending = runSync(params).finally(() => {
            activeAccountSyncs.delete(key);
            setSyncing((prev) => prev.filter((k) => k !== key));
        });
        activeAccountSyncs.set(key, pending);
        setSyncing((prev) => [...prev, key]);
        return pending;
    };
}
