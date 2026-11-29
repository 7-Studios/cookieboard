import { describe, expect, test } from "vitest";
import {
    ACCURACY_TO_RATING,
    estimateGameRating,
    MAX_RATING,
    MIN_RATING,
    ratingFromAccuracy,
} from "@/utils/classification/gameRating";

describe("game rating estimate", () => {
    test("the anchor table is increasing", () => {
        for (let i = 1; i < ACCURACY_TO_RATING.length; i++) {
            expect(ACCURACY_TO_RATING[i][0]).toBeGreaterThan(ACCURACY_TO_RATING[i - 1][0]);
            expect(ACCURACY_TO_RATING[i][1]).toBeGreaterThan(ACCURACY_TO_RATING[i - 1][1]);
        }
    });

    test("accuracy maps monotonically onto the anchors", () => {
        expect(ratingFromAccuracy(70)).toBe(1200);
        expect(ratingFromAccuracy(85)).toBe(2000);
        expect(ratingFromAccuracy(75)).toBe(1450);
        let last = -1;
        for (let a = 0; a <= 100; a += 0.5) {
            const r = ratingFromAccuracy(a);
            expect(r).toBeGreaterThan(last);
            last = r;
        }
    });

    test("clamped to the rating range and rounded to 10", () => {
        expect(estimateGameRating({ accuracy: -5, moves: 30 })).toBe(MIN_RATING);
        expect(estimateGameRating({ accuracy: 120, moves: 30 })).toBe(MAX_RATING);
        expect(estimateGameRating({ accuracy: 75.6, moves: 30 })! % 10).toBe(0);
    });

    test("the PGN rating pulls the estimate toward it, more in short games", () => {
        const alone = estimateGameRating({ accuracy: 80, moves: 40 })!;
        expect(alone).toBe(1700);
        const anchored = estimateGameRating({ accuracy: 80, moves: 40, rating: 600 })!;
        expect(anchored).toBe(1370); // 1700 * 0.7 + 600 * 0.3
        const short = estimateGameRating({ accuracy: 80, moves: 10, rating: 600 })!;
        expect(short).toBeLessThan(anchored);
        expect(short).toBeGreaterThan(600);
    });

    test("too few moves gives no estimate", () => {
        expect(estimateGameRating({ accuracy: 90, moves: 4 })).toBeNull();
    });
});
