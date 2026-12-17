import { info, warn } from "@tauri-apps/plugin-log";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { commands, type NormalizedGame } from "@/bindings";
import { query_games, getDatabases } from "@/utils/db";
import { unwrap } from "@/utils/unwrap";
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

export interface RetentionResult {
    kept: number;
    removed: number;
}

/**
 * Applies the account rule after a sync: keep the `keep` most recent games (null =
 * all) and every favorite. Reports have their own independent retention policy.
 */
export async function applyAccountRetention(
    databaseFile: string,
    keep: KeepLimit,
): Promise<RetentionResult> {
    if (keep === null)
        return { kept: unwrap(await commands.getDbInfo(databaseFile)).game_count, removed: 0 };
    const games = await allGames(databaseFile);
    const favorites = await loadFavorites(databaseFile, true);
    const plan = planRetention(games, favorites, keep);
    if (plan.remove.length === 0) {
        return { kept: plan.keep.length, removed: 0 };
    }

    for (const game of plan.remove) {
        unwrap(await commands.deleteDbGame(databaseFile, game.id));
    }
    try {
        unwrap(await commands.compactDatabase(databaseFile));
    } catch (e) {
        warn(`Could not compact ${databaseFile}: ${e}`);
    }
    info(
        `Sync retention for ${databaseFile}: kept ${plan.keep.length}, removed ${plan.remove.length} games`,
    );
    return { kept: plan.keep.length, removed: plan.remove.length };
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
