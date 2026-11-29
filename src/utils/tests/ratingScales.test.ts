import { describe, expect, test } from "vitest";
import { fromModelScale, ratingPool, toModelScale } from "@/utils/classification/ratingScales";

describe("rating scales", () => {
    test("pool from site and time control", () => {
        expect(ratingPool("Chess.com", "180+2")).toBe("chesscom-blitz");
        expect(ratingPool("Chess.com", "600")).toBe("chesscom-rapid");
        expect(ratingPool("https://lichess.org/abc", "300+0")).toBe("lichess-blitz");
        expect(ratingPool("https://lichess.org/abc", "600+5")).toBe("lichess-rapid");
        expect(ratingPool(null, null)).toBe("lichess-blitz");
    });

    test("ChessGoals anchors and round trips", () => {
        expect(toModelScale(500, "chesscom-blitz")).toBe(1090);
        expect(toModelScale(1290, "lichess-rapid")).toBe(1090);
        expect(toModelScale(815, "chesscom-rapid")).toBe(1090);
        for (const pool of ["lichess-rapid", "chesscom-blitz", "chesscom-rapid"] as const) {
            for (const r of [200, 650, 1500, 2600]) {
                expect(fromModelScale(toModelScale(r, pool), pool)).toBeCloseTo(r, 6);
            }
        }
    });

    test("extends the end segments linearly", () => {
        // chess.com blitz 268 (below the table): 70 Lichess points per 100.
        expect(toModelScale(268, "chesscom-blitz")).toBeCloseTo(1090 - 232 * 0.7, 6);
    });
});
