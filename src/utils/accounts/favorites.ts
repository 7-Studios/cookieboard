import { exists, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { useMemo } from "react";
import useSWR, { mutate as globalMutate } from "swr";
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

export async function loadFavorites(databaseFile: string, strict = false): Promise<Set<string>> {
    const path = favoritesPath(databaseFile);
    try {
        if (!(await exists(path))) return new Set();
        const data = JSON.parse(await readTextFile(path)) as { keys?: unknown };
        if (strict && (!Array.isArray(data.keys) || data.keys.some((k) => typeof k !== "string")))
            throw new Error("Invalid favorites file");
        return new Set(
            Array.isArray(data.keys) ? data.keys.filter((k) => typeof k === "string") : [],
        );
    } catch (e) {
        if (strict) throw e;
        return new Set();
    }
}

export async function saveFavorites(databaseFile: string, keys: Set<string>): Promise<void> {
    await writeTextFile(
        favoritesPath(databaseFile),
        JSON.stringify({ version: 1, keys: [...keys].sort() }),
    );
    window.dispatchEvent(new Event("analysis-refresh"));
}

/** The favorite star color (chess.com-like gold). */
export const FAVORITE_YELLOW = "#F5C542";

export const favoritesSwrKey = (databaseFile: string) => ["favorites", databaseFile] as const;

type GameLike = Pick<NormalizedGame, "site" | "date" | "time" | "white" | "black">;

/**
 * Favorites of one database, shared by every view through SWR. The cache holds a
 * sorted array: SWR compares data by hash and every Set hashes alike, so a Set
 * never re-rendered the other views. Toggling updates the cache first (instant
 * star everywhere) and then saves.
 */
export function useFavorites(databaseFile: string | null | undefined) {
    const key = databaseFile ? favoritesSwrKey(databaseFile) : null;
    const { data } = useSWR(key, async () => [...(await loadFavorites(databaseFile!))].sort());
    const favorites = useMemo(() => new Set(data ?? []), [data]);
    const isFavorite = (g: GameLike) => favorites.has(gameKey(g));
    const toggle = async (g: GameLike) => {
        if (!databaseFile || !key) return;
        const gk = gameKey(g);
        const flip = (keys: Iterable<string>) => {
            const next = new Set(keys);
            if (next.has(gk)) next.delete(gk);
            else next.add(gk);
            return [...next].sort();
        };
        await globalMutate(key, flip(favorites), { revalidate: false });
        await saveFavorites(databaseFile, new Set(flip(await loadFavorites(databaseFile))));
    };
    return { favorites, isFavorite, toggle, loaded: data !== undefined };
}
