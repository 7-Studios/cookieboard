import { info, warn } from "@tauri-apps/plugin-log";
import { BaseDirectory, exists, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import { commands, type NormalizedGame } from "@/bindings";
import { getMainLine, parsePGN } from "@/utils/chess";
import { query_games } from "@/utils/db";
import { gameHash, reportDirectory } from "@/utils/reports/format";
import { unwrap } from "@/utils/unwrap";
import { getDatabases } from "@/utils/db";
import { accountOwner } from "@/utils/gameDisplay";
import { syncAvatars } from "./avatars";
import { loadFavorites } from "./favorites";
import { dropKnownGames, gameKey, type KeepLimit, planRetention } from "./retention";

/** Every game of a database. */
async function allGames(databaseFile: string): Promise<NormalizedGame[]> {
    const games: NormalizedGame[] = [];
    for (let page = 1; ; page++) {
        const res = await query_games(databaseFile, {
            options: { skipCount: true, page, pageSize: 1000, sort: "id", direction: "asc" },
        });
        games.push(...res.data);
        if (res.data.length < 1000) return games;
    }
}

/** Report folder name of a database game (same hash the report panel uses). */
async function reportHashOf(game: NormalizedGame): Promise<string | null> {
    try {
        const tree = await parsePGN(game.moves, game.fen);
        return await gameHash(tree.root.fen, getMainLine(tree.root));
    } catch {
        return null;
    }
}

export interface RetentionResult {
    kept: number;
    removed: number;
    reportsRemoved: number;
}

/**
 * Applies the account rule after a sync: keep the `keep` most recent games (null =
 * all) and every favorite, delete the rest along with their saved reports (reports
 * of favorites and of games still kept are never touched).
 */
export async function applyAccountRetention(
    databaseFile: string,
    keep: KeepLimit,
): Promise<RetentionResult> {
    const games = await allGames(databaseFile);
    const favorites = await loadFavorites(databaseFile);
    const plan = planRetention(games, favorites, keep);
    if (plan.remove.length === 0) {
        return { kept: plan.keep.length, removed: 0, reportsRemoved: 0 };
    }

    // Hashes still in use (kept games) protect their reports, e.g. a favorite with
    // the same moves as a removed game.
    const keptHashes = new Set(
        (
            await Promise.all(plan.keep.filter((g) => favorites.has(gameKey(g))).map(reportHashOf))
        ).filter((h): h is string => h !== null),
    );
    const removedHashes = new Set<string>();
    for (const game of plan.remove) {
        const hash = await reportHashOf(game);
        if (hash && !keptHashes.has(hash)) removedHashes.add(hash);
        unwrap(await commands.deleteDbGame(databaseFile, game.id));
    }

    let reportsRemoved = 0;
    for (const hash of removedHashes) {
        const dir = reportDirectory(hash);
        try {
            if (await exists(dir, { baseDir: BaseDirectory.AppData })) {
                await remove(dir, { baseDir: BaseDirectory.AppData, recursive: true });
                reportsRemoved++;
            }
        } catch (e) {
            warn(`Could not remove reports in ${dir}: ${e}`);
        }
    }

    try {
        unwrap(await commands.compactDatabase(databaseFile));
    } catch (e) {
        warn(`Could not compact ${databaseFile}: ${e}`);
    }
    info(
        `Sync retention for ${databaseFile}: kept ${plan.keep.length}, removed ${plan.remove.length} games and ${reportsRemoved} report folders`,
    );
    return { kept: plan.keep.length, removed: plan.remove.length, reportsRemoved };
}

/**
 * Before converting a deeper fetch into an existing account database: removes from
 * the downloaded PGN the games the database already has (the conversion only skips
 * games by date, so they would be stored twice).
 */
export async function dropStoredGames(pgnPath: string, databaseFile: string): Promise<number> {
    const known = new Set((await allGames(databaseFile)).map(gameKey));
    const fresh = dropKnownGames(await readTextFile(pgnPath), known);
    await writeTextFile(pgnPath, fresh.join("\n\n"));
    return fresh.length;
}

const playersOf = (games: NormalizedGame[]) => games.flatMap((g) => [g.white, g.black]);

/**
 * chess.com avatars after a sync: the owner's is refetched, new opponents' are
 * fetched, and avatars of players found in no account database game are removed.
 */
export async function syncAccountAvatars(databaseFile: string, owner: string) {
    const accountFiles = (await getDatabases())
        .filter((d) => d.type === "success" && accountOwner(d.file))
        .map((d) => (d as { file: string }).file);
    if (!accountFiles.includes(databaseFile)) accountFiles.push(databaseFile);
    const all: string[] = [];
    let mine: string[] = [];
    for (const file of accountFiles) {
        const players = playersOf(await allGames(file));
        all.push(...players);
        if (file === databaseFile) mine = players;
    }
    const owners = accountFiles.map((f) => accountOwner(f)).filter((o): o is string => !!o);
    return syncAvatars({
        owner,
        playersInThisAccount: mine,
        playersInAllAccounts: all,
        owners: [...owners, owner],
    });
}
