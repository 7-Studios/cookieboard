import { describe, expect, it } from "vitest";
import type { NormalizedGame } from "@/bindings";
import { CLASSIFICATIONS, type ClassificationCounts } from "@/utils/classification/types";
import { applyViewer, matchesPlayer, NO_FILTERS, type ViewerSort } from "@/utils/viewerFilters";

const counts = (extra: Partial<ClassificationCounts> = {}) =>
    ({
        ...Object.fromEntries(CLASSIFICATIONS.map((c) => [c, 0])),
        ...extra,
    }) as ClassificationCounts;

const game = (
    id: number,
    white: string,
    black: string,
    result: NormalizedGame["result"],
    tc = "600",
) =>
    ({
        id,
        white,
        black,
        result,
        time_control: tc,
        white_elo: 1500 + id,
        black_elo: 1600 + id,
        ply_count: id * 10,
        fen: "",
        moves: "",
        event: "",
        site: "",
    }) as NormalizedGame;

// Newest first, as the database returns them.
const games = [
    game(1, "me", "a", "1-0"),
    game(2, "b", "me", "1-0", "60"),
    game(3, "me", "c", "1/2-1/2"),
    game(4, "x", "y", "0-1"),
];
const stats = new Map([
    [
        1,
        {
            white: { accuracy: 90, gameRating: 1800, counts: counts({ brilliant: 1 }) },
            black: { accuracy: 70, gameRating: 1200, counts: counts() },
        },
    ],
    [
        2,
        {
            white: { accuracy: 95, gameRating: 2000, counts: counts() },
            black: { accuracy: 60, gameRating: 1000, counts: counts({ blunder: 2 }) },
        },
    ],
    [
        3,
        {
            white: { accuracy: 80, gameRating: 1500, counts: counts() },
            black: { accuracy: 85, gameRating: 1600, counts: counts({ brilliant: 1 }) },
        },
    ],
]);
const run = (sort: ViewerSort, filters = NO_FILTERS, owner: string | null = "me") =>
    applyViewer(games, {
        sort,
        filters,
        owner,
        stats: (g) => stats.get(g.id) ?? null,
        isFavorite: (g) => g.id === 3,
    }).map((g) => g.id);

describe("applyViewer", () => {
    it("orders by my accuracy, unanalyzed games last", () => {
        expect(run("myAccuracy")).toEqual([1, 3, 2, 4]);
        expect(run("myAccuracyLow")).toEqual([2, 3, 1, 4]);
    });
    it("orders by the game's average accuracy", () => {
        expect(run("gameAccuracy")).toEqual([3, 1, 2, 4]);
    });
    it("keeps the base orders", () => {
        expect(run("recent")).toEqual([1, 2, 3, 4]);
        expect(run("oldest")).toEqual([4, 3, 2, 1]);
        expect(run("favorites")).toEqual([3, 1, 2, 4]);
        expect(run("longest")).toEqual([4, 3, 2, 1]);
    });
    it("filters by my result, color, pace and move types", () => {
        expect(run("recent", { ...NO_FILTERS, result: "win" })).toEqual([1]);
        expect(run("recent", { ...NO_FILTERS, color: "black" })).toEqual([2]);
        expect(run("recent", { ...NO_FILTERS, speeds: ["bullet"] })).toEqual([2]);
        // My brilliant moves only: game 3's brilliant was the opponent's.
        expect(run("recent", { ...NO_FILTERS, moves: ["brilliant"] })).toEqual([1]);
        expect(run("recent", { ...NO_FILTERS, moves: ["brilliant"] }, null)).toEqual([1, 3]);
        expect(run("recent", { ...NO_FILTERS, analyzed: true })).toEqual([1, 2, 3]);
    });
});

describe("matchesPlayer", () => {
    const g = { white: "Luk7oTemido", black: "José_Silva" };
    it("matches either player, ignoring case and accents", () => {
        expect(matchesPlayer(g, "temido")).toBe(true);
        expect(matchesPlayer(g, "jose")).toBe(true);
        expect(matchesPlayer(g, "  ")).toBe(true);
        expect(matchesPlayer(g, "magnus")).toBe(false);
    });
});
