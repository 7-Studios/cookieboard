import { describe, expect, test } from "vitest";
import { gameKey, newestArchivesCovering, planRetention } from "@/utils/accounts/retention";

/** Game n played on day n (higher n = more recent). */
const game = (n: number, site = "Chess.com") => ({
    id: n,
    site,
    date: `2026.${String(1 + Math.floor(n / 28)).padStart(2, "0")}.${String(1 + (n % 28)).padStart(2, "0")}`,
    time: `12:${String(n % 60).padStart(2, "0")}:00`,
    white: "luk7otemido",
    black: `opponent${n}`,
});
const games = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => game(from + i));
const ids = (gs: { id: number }[]) => gs.map((g) => g.id).sort((a, b) => a - b);

describe("account retention", () => {
    test("keeps the 100 most recent and removes older non-favorites", () => {
        const plan = planRetention(games(1, 110), new Set());
        expect(plan.keep).toHaveLength(100);
        expect(ids(plan.remove)).toEqual(ids(games(1, 10)));
    });

    test("Luka's example: 3 old favorites + 10 new games -> 103 games", () => {
        // 100 games (1..100), favorites 1, 2 and 3; then 10 new games (101..110).
        const favorites = new Set([game(1), game(2), game(3)].map(gameKey));
        const plan = planRetention(games(1, 110), favorites);
        expect(plan.keep).toHaveLength(103);
        expect(ids(plan.remove)).toEqual([4, 5, 6, 7, 8, 9, 10]);
    });

    test("favorites inside the top 100 count toward the 100", () => {
        const favorites = new Set([game(105), game(50)].map(gameKey));
        const plan = planRetention(games(1, 110), favorites);
        expect(plan.keep).toHaveLength(100);
        expect(ids(plan.remove)).toEqual(ids(games(1, 10)));
    });

    test("no new games: nothing is removed", () => {
        const plan = planRetention(games(1, 100), new Set());
        expect(plan.remove).toEqual([]);
        expect(plan.keep).toHaveLength(100);
    });

    test("empty account database", () => {
        expect(planRetention([], new Set())).toEqual({ keep: [], remove: [] });
    });

    test("game keys: lichess URL, else date, time and players", () => {
        expect(gameKey(game(1, "https://lichess.org/AbCdEf12"))).toBe(
            "https://lichess.org/AbCdEf12",
        );
        expect(gameKey(game(1))).toBe("2026.01.02 12:01:00|luk7otemido|opponent1");
    });

    test("first sync fetches only the newest months needed for 100 games", () => {
        const archives = ["2020/01", "2025/12", "2026/10", "2026/11"];
        expect(newestArchivesCovering(archives, [49, 30, 60, 30])).toEqual([
            "2026/11",
            "2026/10",
            "2025/12",
        ]);
        expect(newestArchivesCovering(archives, [10, 10, 10, 10])).toEqual([
            "2026/11",
            "2026/10",
            "2025/12",
            "2020/01",
        ]);
        expect(newestArchivesCovering([], [])).toEqual([]);
    });
});
