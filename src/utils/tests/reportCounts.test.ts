import { describe, expect, test } from "vitest";
import { emptyCounts } from "@/utils/classification/types";
import { nonZeroCounts, playerSide } from "@/utils/reports/counts";

describe("playerSide", () => {
    const game = { white: "Luk7otemido", black: "Opponent" };
    test("matches either side, ignoring case", () => {
        expect(playerSide(game, "luk7otemido")).toBe("white");
        expect(playerSide(game, "OPPONENT")).toBe("black");
    });
    test("null without a match or a player", () => {
        expect(playerSide(game, "someone")).toBeNull();
        expect(playerSide(game, null)).toBeNull();
    });
});

describe("nonZeroCounts", () => {
    test("keeps categories with moves, in Game Review order", () => {
        const counts = { ...emptyCounts(), blunder: 1, best: 12, brilliant: 1, book: 4, miss: 2 };
        expect(nonZeroCounts(counts)).toEqual([
            { classification: "brilliant", count: 1 },
            { classification: "best", count: 12 },
            { classification: "book", count: 4 },
            { classification: "miss", count: 2 },
            { classification: "blunder", count: 1 },
        ]);
    });
    test("empty when no move is classified", () => {
        expect(nonZeroCounts(emptyCounts())).toEqual([]);
    });
});
