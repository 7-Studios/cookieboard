import type { NormalizedGame } from "@/bindings";

/**
 * Account databases keep the player's most recent games plus every favorite.
 * Pure functions, so the rule is unit tested (src/utils/tests/retention.test.ts).
 */

/** Default number of most recent games an account database keeps. */
export const KEEP_RECENT = 100;

/** Games kept by an account database: a count, or null for every game. */
export type KeepLimit = number | null;

/** Preset choices of the sync setting (null = every game of the account). */
export const KEEP_CHOICES: KeepLimit[] = [50, 100, 250, 500, 1000, null];

/** True when `limit` asks for more games than a fetch of depth `fetched` got. */
export function goesDeeper(limit: KeepLimit, fetched: KeepLimit): boolean {
    if (fetched === null) return false;
    return limit === null || limit > fetched;
}

/**
 * Approximate disk use of one synced game: the downloaded PGN (chess.com includes
 * clocks, ~2.2 KB; Lichess without clocks, ~0.9 KB) plus its database row.
 */
const BYTES_PER_GAME = { chesscom: 2700, lichess: 1400 } as const;

/** Estimated size of syncing `games` games of an account. */
export function estimatedSyncBytes(type: "lichess" | "chesscom", games: number): number {
    return Math.max(0, games) * BYTES_PER_GAME[type];
}

/** "850 KB", "12.4 MB", "1.2 GB". */
export function formatBytes(bytes: number): string {
    if (bytes < 1000 * 1000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
    if (bytes < 1000 * 1000 * 1000) return `${(bytes / 1000 / 1000).toFixed(1)} MB`;
    return `${(bytes / 1000 / 1000 / 1000).toFixed(1)} GB`;
}

/**
 * Stable key of a game across syncs. Lichess stores the game URL in `site`;
 * chess.com's link is not kept by the database, so its games are identified by
 * UTC date and time plus both players (unique for one account).
 */
export function gameKey(
    g: Pick<NormalizedGame, "site" | "date" | "time" | "white" | "black">,
): string {
    if (/^https?:\/\//.test(g.site ?? "")) return g.site;
    return `${g.date ?? "?"} ${g.time ?? "?"}|${g.white}|${g.black}`;
}

/** Sort key: "YYYY.MM.DD HH:MM:SS" sorts chronologically as text. */
function timestamp(g: Pick<NormalizedGame, "date" | "time">): string {
    return `${g.date ?? ""} ${g.time ?? ""}`;
}

export interface RetentionPlan<G> {
    keep: G[];
    remove: G[];
}

/**
 * Keeps the `keepRecent` most recent games (favorite or not) and every favorite;
 * removes the older games that are not favorites (`null` keeps every game). Ties
 * keep the higher id (newer import).
 */
export function planRetention<
    G extends Pick<NormalizedGame, "id" | "site" | "date" | "time" | "white" | "black">,
>(
    games: G[],
    favorites: ReadonlySet<string>,
    keepRecent: KeepLimit = KEEP_RECENT,
): RetentionPlan<G> {
    const sorted = [...games].sort((a, b) => {
        const t = timestamp(b).localeCompare(timestamp(a));
        return t !== 0 ? t : b.id - a.id;
    });
    const keep: G[] = [];
    const remove: G[] = [];
    sorted.forEach((g, i) => {
        if (keepRecent === null || i < keepRecent || favorites.has(gameKey(g))) keep.push(g);
        else remove.push(g);
    });
    return { keep, remove };
}

/** Splits a PGN file into its games (each starts with an `[Event ` tag line). */
export function splitPgnGames(text: string): string[] {
    return text
        .split(/\r?\n(?=\[Event )/)
        .map((g) => g.trim())
        .filter((g) => g.startsWith("[Event "));
}

/** `gameKey` of a PGN game, from its tags (UTC date and time when present). */
export function pgnGameKey(pgn: string): string {
    const tag = (name: string) => pgn.match(new RegExp(`^\\[${name} "([^"]*)"\\]`, "m"))?.[1];
    return gameKey({
        site: tag("Site") ?? "",
        date: tag("UTCDate") ?? tag("Date") ?? null,
        time: tag("UTCTime") ?? tag("Time") ?? null,
        white: tag("White") ?? "",
        black: tag("Black") ?? "",
    });
}

/** The games of a PGN file that are not already stored (by `gameKey`). */
export function dropKnownGames(text: string, known: ReadonlySet<string>): string[] {
    return splitPgnGames(text).filter((g) => !known.has(pgnGameKey(g)));
}

/**
 * For a first sync (empty account database): the archive months to fetch, newest
 * first, stopping once `needed` games are covered. `counts[i]` is the number of
 * games in `archives[i]` (oldest first, as chess.com lists them).
 */
export function newestArchivesCovering(
    archives: string[],
    counts: number[],
    needed = KEEP_RECENT,
): string[] {
    const picked: string[] = [];
    let total = 0;
    for (let i = archives.length - 1; i >= 0 && total < needed; i--) {
        picked.push(archives[i]);
        total += counts[i] ?? 0;
    }
    return picked;
}
