import { describe, expect, test } from "vitest";
import {
    dropKnownGames,
    estimatedSyncBytes,
    formatBytes,
    gameKey,
    goesDeeper,
    newestArchivesCovering,
    pgnGameKey,
    planRetention,
    splitPgnGames,
} from "@/utils/accounts/retention";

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

describe("sync limit", () => {
    test("a custom limit keeps that many recent games plus favorites", () => {
        const favorites = new Set([game(1)].map(gameKey));
        const plan = planRetention(games(1, 300), favorites, 250);
        expect(plan.keep).toHaveLength(251);
        expect(plan.remove).toHaveLength(49);
    });

    test("null keeps every game", () => {
        const plan = planRetention(games(1, 300), new Set(), null);
        expect(plan.keep).toHaveLength(300);
        expect(plan.remove).toEqual([]);
    });

    test("a fetch goes deeper only when the limit grows", () => {
        expect(goesDeeper(100, 100)).toBe(false);
        expect(goesDeeper(50, 100)).toBe(false);
        expect(goesDeeper(250, 100)).toBe(true);
        expect(goesDeeper(null, 100)).toBe(true);
        expect(goesDeeper(null, null)).toBe(false);
        expect(goesDeeper(1000, null)).toBe(false);
    });

    test("estimated size", () => {
        expect(formatBytes(estimatedSyncBytes("chesscom", 100))).toBe("270 KB");
        expect(formatBytes(estimatedSyncBytes("lichess", 10000))).toBe("14.0 MB");
        expect(formatBytes(estimatedSyncBytes("chesscom", 0))).toBe("1 KB");
    });
});

describe("deeper fetch drops games already stored", () => {
    const pgn = (site: string, date: string, time: string, black: string) =>
        `[Event "Live Chess"]\n[Site "${site}"]\n[Date "${date}"]\n[White "luk7otemido"]\n[Black "${black}"]\n[UTCDate "${date}"]\n[UTCTime "${time}"]\n\n1. e4 e5 1-0`;

    test("chess.com games by UTC date, time and players", () => {
        const text = [
            pgn("Chess.com", "2026.01.02", "12:01:00", "opponent1"),
            pgn("Chess.com", "2026.01.03", "12:02:00", "opponent2"),
        ].join("\n\n");
        expect(splitPgnGames(text)).toHaveLength(2);
        const fresh = dropKnownGames(text, new Set([gameKey(game(1))]));
        expect(fresh).toHaveLength(1);
        expect(fresh[0]).toContain("opponent2");
    });

    test("lichess games by URL", () => {
        const text = `${pgn("https://lichess.org/a", "2026.01.02", "12:00:00", "x")}\r\n\r\n${pgn("https://lichess.org/b", "2026.01.02", "12:00:00", "x")}\r\n`;
        expect(pgnGameKey(splitPgnGames(text)[1])).toBe("https://lichess.org/b");
        expect(dropKnownGames(text, new Set(["https://lichess.org/a"]))).toHaveLength(1);
    });
});
