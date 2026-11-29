import { describe, expect, test } from "vitest";
import {
    estimateGameRating,
    EXPECTED_ACCURACY,
    expectedAccuracy,
    MAX_RATING,
    MAX_SWING,
    MIN_RATING,
    ratingFromAccuracy,
} from "@/utils/classification/gameRating";

describe("game rating estimate", () => {
    test("the expected-accuracy table is increasing", () => {
        for (let i = 1; i < EXPECTED_ACCURACY.length; i++) {
            expect(EXPECTED_ACCURACY[i][0]).toBeGreaterThan(EXPECTED_ACCURACY[i - 1][0]);
            expect(EXPECTED_ACCURACY[i][1]).toBeGreaterThan(EXPECTED_ACCURACY[i - 1][1]);
        }
    });

    test("about 78% is typical around 600", () => {
        expect(expectedAccuracy(600)).toBeCloseTo(77.25, 1);
        expect(ratingFromAccuracy(77.25)).toBeCloseTo(600, 0);
    });

    test("matches chess.com on luk7otemido x aichessalt (1300 / 800)", () => {
        const white = estimateGameRating({ accuracy: 96.3, moves: 50, rating: 588 })!;
        const black = estimateGameRating({ accuracy: 86.6, moves: 49, rating: 503 })!;
        expect(white).toBeGreaterThanOrEqual(1200);
        expect(white).toBeLessThanOrEqual(1300);
        expect(black).toBeGreaterThanOrEqual(800);
        expect(black).toBeLessThanOrEqual(870);
    });

    test("an ordinary game stays near the real ratings", () => {
        // sanchai1233 (550) 75.6% and luk7otemido (608) 81.6% over 50 moves each.
        const white = estimateGameRating({ accuracy: 75.6, moves: 50, rating: 550 })!;
        const black = estimateGameRating({ accuracy: 81.6, moves: 50, rating: 608 })!;
        expect(Math.abs(white - 550)).toBeLessThanOrEqual(100);
        expect(black).toBeGreaterThan(608);
        expect(black).toBeLessThanOrEqual(800);
    });

    test("one game moves the estimate at most MAX_SWING from the PGN rating", () => {
        expect(estimateGameRating({ accuracy: 100, moves: 40, rating: 100 })).toBe(100 + MAX_SWING);
        expect(estimateGameRating({ accuracy: 0, moves: 40, rating: 1000 })).toBe(1000 - MAX_SWING);
    });

    test("short games move it less", () => {
        const long = estimateGameRating({ accuracy: 90, moves: 40, rating: 800 })!;
        const short = estimateGameRating({ accuracy: 90, moves: 10, rating: 800 })!;
        expect(short).toBeLessThan(long);
        expect(short).toBeGreaterThan(800);
    });

    test("without a rating the accuracy is read through the table", () => {
        expect(estimateGameRating({ accuracy: 82, moves: 30 })).toBe(1200);
        expect(estimateGameRating({ accuracy: 50, moves: 30 })).toBe(MIN_RATING);
        expect(estimateGameRating({ accuracy: 100, moves: 30 })).toBe(MAX_RATING);
    });

    test("too few moves gives no estimate", () => {
        expect(estimateGameRating({ accuracy: 90, moves: 4, rating: 1500 })).toBeNull();
    });
});
