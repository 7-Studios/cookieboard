import type { NormalizedGame } from "@/bindings";
import type { Classification } from "@/utils/classification/types";
import { parseTimeControl, resultFor, type Speed } from "@/utils/gameDisplay";
import { playerSide } from "@/utils/reports/counts";
import type { SideStats } from "@/utils/reports/latest";

/** Database Viewer orders. "my…" use the account owner's side of each game. */
export const VIEWER_SORTS = [
    "recent",
    "oldest",
    "favorites",
    "myAccuracy",
    "myAccuracyLow",
    "gameAccuracy",
    "gameAccuracyLow",
    "myGameRating",
    "opponentRating",
    "longest",
    "shortest",
] as const;
export type ViewerSort = (typeof VIEWER_SORTS)[number];

/** Orders that need each game's report stats. */
export const STATS_SORTS = new Set<ViewerSort>([
    "myAccuracy",
    "myAccuracyLow",
    "gameAccuracy",
    "gameAccuracyLow",
    "myGameRating",
]);
/** Orders that only make sense with an account owner. */
export const OWNER_SORTS = new Set<ViewerSort>([
    "myAccuracy",
    "myAccuracyLow",
    "myGameRating",
    "opponentRating",
]);

export interface ViewerFilters {
    result: "all" | "win" | "draw" | "loss";
    color: "all" | "white" | "black";
    speeds: Speed[];
    /** The owner (or, without one, either player) made at least one move of each. */
    moves: Classification[];
    /** Only games with a Stockfish report. */
    analyzed: boolean;
}

export const NO_FILTERS: ViewerFilters = {
    result: "all",
    color: "all",
    speeds: [],
    moves: [],
    analyzed: false,
};

export function activeFilterCount(f: ViewerFilters): number {
    return (
        (f.result !== "all" ? 1 : 0) +
        (f.color !== "all" ? 1 : 0) +
        (f.speeds.length ? 1 : 0) +
        (f.moves.length ? 1 : 0) +
        (f.analyzed ? 1 : 0)
    );
}

export function needsStats(sort: ViewerSort, f: ViewerFilters): boolean {
    return STATS_SORTS.has(sort) || f.moves.length > 0 || f.analyzed;
}

type Stats = Record<"white" | "black", SideStats> | null | undefined;

/**
 * Filters and orders the loaded games (newest first on input). Games whose value is
 * unknown (no report, no rating) go last, in their original order.
 */
export function applyViewer(
    games: NormalizedGame[],
    {
        sort,
        filters,
        owner,
        stats,
        isFavorite,
    }: {
        sort: ViewerSort;
        filters: ViewerFilters;
        owner: string | null;
        stats: (game: NormalizedGame) => Stats;
        isFavorite: (game: NormalizedGame) => boolean;
    },
): NormalizedGame[] {
    const out = games.filter((g) => {
        const side = playerSide(g, owner);
        if (filters.result !== "all" && resultFor(g, owner) !== filters.result) return false;
        if (filters.color !== "all" && side !== filters.color) return false;
        if (filters.speeds.length) {
            const speed = parseTimeControl(g.time_control)?.speed;
            if (!speed || !filters.speeds.includes(speed)) return false;
        }
        if (filters.analyzed || filters.moves.length) {
            const s = stats(g);
            if (!s) return false;
            if (filters.moves.length) {
                const sides = side ? [s[side]] : [s.white, s.black];
                const has = (c: Classification) => sides.some((x) => (x.counts[c] ?? 0) > 0);
                if (!filters.moves.every(has)) return false;
            }
        }
        return true;
    });

    const mine = (g: NormalizedGame) => {
        const side = playerSide(g, owner);
        return side ? stats(g)?.[side] : undefined;
    };
    const value = (g: NormalizedGame): number | null | undefined => {
        switch (sort) {
            case "myAccuracy":
            case "myAccuracyLow":
                return mine(g)?.accuracy;
            case "gameAccuracy":
            case "gameAccuracyLow": {
                const s = stats(g);
                return s ? (s.white.accuracy + s.black.accuracy) / 2 : null;
            }
            case "myGameRating":
                return mine(g)?.gameRating;
            case "opponentRating": {
                const side = playerSide(g, owner);
                return side === "white" ? g.black_elo : side === "black" ? g.white_elo : null;
            }
            case "longest":
            case "shortest":
                return g.ply_count;
            default:
                return null;
        }
    };

    if (sort === "recent") return out;
    if (sort === "oldest") return [...out].reverse();
    if (sort === "favorites") {
        return [...out.filter(isFavorite), ...out.filter((g) => !isFavorite(g))];
    }
    const ascending = sort === "myAccuracyLow" || sort === "gameAccuracyLow" || sort === "shortest";
    const keyed = out.map((g, i) => ({ g, i, v: value(g) }));
    keyed.sort((a, b) => {
        const av = a.v ?? null;
        const bv = b.v ?? null;
        if (av === null || bv === null) {
            if (av === bv) return a.i - b.i;
            return av === null ? 1 : -1;
        }
        return (ascending ? av - bv : bv - av) || a.i - b.i;
    });
    return keyed.map((k) => k.g);
}

const fold = (s: string) =>
    s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();

/** Whether either player's name contains the query (case and accents ignored). */
export function matchesPlayer(
    game: Pick<NormalizedGame, "white" | "black">,
    query: string,
): boolean {
    const q = fold(query.trim());
    if (!q) return true;
    return fold(game.white ?? "").includes(q) || fold(game.black ?? "").includes(q);
}
