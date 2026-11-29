import type { NormalizedGame } from "@/bindings";

/**
 * Account databases keep the player's most recent games plus every favorite.
 * Pure functions, so the rule is unit tested (src/utils/tests/retention.test.ts).
 */

/** How many of the most recent games an account database keeps. */
export const KEEP_RECENT = 100;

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
 * removes the older games that are not favorites. Ties keep the higher id (newer
 * import).
 */
export function planRetention<
    G extends Pick<NormalizedGame, "id" | "site" | "date" | "time" | "white" | "black">,
>(games: G[], favorites: ReadonlySet<string>, keepRecent = KEEP_RECENT): RetentionPlan<G> {
    const sorted = [...games].sort((a, b) => {
        const t = timestamp(b).localeCompare(timestamp(a));
        return t !== 0 ? t : b.id - a.id;
    });
    const keep: G[] = [];
    const remove: G[] = [];
    sorted.forEach((g, i) => {
        if (i < keepRecent || favorites.has(gameKey(g))) keep.push(g);
        else remove.push(g);
    });
    return { keep, remove };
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
