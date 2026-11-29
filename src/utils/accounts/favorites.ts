import { exists, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import useSWR from "swr";
import type { NormalizedGame } from "@/bindings";
import { gameKey } from "./retention";

/**
 * Favorite games of a database, stored next to it as `<name>.favorites.json`
 * (a list of game keys, see `gameKey`). Kept outside the database so syncing
 * (which rewrites and prunes the account database) never loses them.
 */
export function favoritesPath(databaseFile: string): string {
    return databaseFile.replace(/\.(duckdb|db3)$/i, "") + ".favorites.json";
}

export async function loadFavorites(databaseFile: string): Promise<Set<string>> {
    const path = favoritesPath(databaseFile);
    try {
        if (!(await exists(path))) return new Set();
        const data = JSON.parse(await readTextFile(path)) as { keys?: unknown };
        return new Set(
            Array.isArray(data.keys) ? data.keys.filter((k) => typeof k === "string") : [],
        );
    } catch {
        return new Set();
    }
}

export async function saveFavorites(databaseFile: string, keys: Set<string>): Promise<void> {
    await writeTextFile(
        favoritesPath(databaseFile),
        JSON.stringify({ version: 1, keys: [...keys].sort() }),
    );
}

/** The favorite star color (chess.com-like gold). */
export const FAVORITE_YELLOW = "#F5C542";

export const favoritesSwrKey = (databaseFile: string) => ["favorites", databaseFile] as const;

type GameLike = Pick<NormalizedGame, "site" | "date" | "time" | "white" | "black">;

/** Favorites of one database, with a toggle that saves right away. */
export function useFavorites(databaseFile: string | null | undefined) {
    const { data, mutate } = useSWR(databaseFile ? favoritesSwrKey(databaseFile) : null, () =>
        loadFavorites(databaseFile!),
    );
    const favorites = data ?? new Set<string>();
    const isFavorite = (g: GameLike) => favorites.has(gameKey(g));
    const toggle = async (g: GameLike) => {
        if (!databaseFile) return;
        const next = new Set(await loadFavorites(databaseFile));
        const key = gameKey(g);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        await saveFavorites(databaseFile, next);
        await mutate(next, { revalidate: false });
    };
    return { favorites, isFavorite, toggle, loaded: data !== undefined };
}
