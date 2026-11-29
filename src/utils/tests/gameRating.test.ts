import { describe, expect, test } from "vitest";
import {
    estimateGameRating,
    EXPECTED_ACCURACY,
    expectedAccuracy,
    MAX_RATING,
    MAX_SWING,
    MIN_RATING,
    ratingFromAccuracy,
    RESULT_BONUS,
} from "@/utils/classification/gameRating";

describe("game rating estimate", () => {
    test("the expected-accuracy table is increasing", () => {
        for (let i = 1; i < EXPECTED_ACCURACY.length; i++) {
            expect(EXPECTED_ACCURACY[i][0]).toBeGreaterThan(EXPECTED_ACCURACY[i - 1][0]);
            expect(EXPECTED_ACCURACY[i][1]).toBeGreaterThan(EXPECTED_ACCURACY[i - 1][1]);
        }
    });

    test("typical accuracy is about 71% around 600", () => {
        expect(expectedAccuracy(600)).toBeCloseTo(71, 1);
        expect(ratingFromAccuracy(71)).toBeCloseTo(600, 0);
    });

    // chess.com references: [player, PGN rating, our accuracy, moves, result, chess.com].
    const REFERENCES = [
        ["luk7otemido vs aichessalt", 588, 96.9, 50, "win", 1300],
        ["aichessalt vs luk7otemido", 503, 90.6, 49, "loss", 800],
        ["luk7otemido vs yoyo9761321", 889, 72.9, 10, "win", 1000],
        ["yoyo9761321 vs luk7otemido", 712, 58.5, 9, "loss", 300],
        ["GalinhaPulaPula vs MISTERSAFSA", 268, 92.9, 32, "win", 1000],
        ["MISTERSAFSA vs GalinhaPulaPula", 254, 84.9, 31, "loss", 450],
    ] as const;

    test.each(REFERENCES)(
        "%s: within 100 of chess.com",
        (_, rating, accuracy, moves, result, chessCom) => {
            const estimate = estimateGameRating({ accuracy, moves, rating, result })!;
            expect(Math.abs(estimate - chessCom)).toBeLessThanOrEqual(100);
        },
    );

    test("RMS error over the chess.com references stays small", () => {
        const errors = REFERENCES.map(
            ([, rating, accuracy, moves, result, chessCom]) =>
                estimateGameRating({ accuracy, moves, rating, result })! - chessCom,
        );
        const rms = Math.sqrt(errors.reduce((a, e) => a + e * e, 0) / errors.length);
        expect(rms).toBeLessThan(50);
    });

    test("a win adds RESULT_BONUS, a loss removes it, a draw does neither", () => {
        const base = { accuracy: 72, moves: 30, rating: 800 };
        const draw = estimateGameRating({ ...base, result: "draw" })!;
        expect(estimateGameRating(base)).toBe(draw);
        expect(estimateGameRating({ ...base, result: "win" })).toBe(draw + RESULT_BONUS);
        expect(estimateGameRating({ ...base, result: "loss" })).toBe(draw - RESULT_BONUS);
    });

    test("one game moves the estimate at most MAX_SWING from the PGN rating", () => {
        expect(estimateGameRating({ accuracy: 100, moves: 40, rating: 100 })!).toBeLessThanOrEqual(
            100 + MAX_SWING,
        );
        expect(estimateGameRating({ accuracy: 0, moves: 40, rating: 1000 })).toBe(1000 - MAX_SWING);
    });

    test("short games are not damped (chess.com moved a 9-move game by -412)", () => {
        const long = estimateGameRating({ accuracy: 60, moves: 40, rating: 700 })!;
        const short = estimateGameRating({ accuracy: 60, moves: 9, rating: 700 })!;
        expect(short).toBe(long);
    });

    test("without a rating the accuracy is read through the table", () => {
        expect(estimateGameRating({ accuracy: 75, moves: 30 })).toBe(1200);
        expect(estimateGameRating({ accuracy: 40, moves: 30 })).toBe(MIN_RATING);
        expect(estimateGameRating({ accuracy: 100, moves: 30 })).toBe(MAX_RATING);
    });

    test("too few moves gives no estimate", () => {
        expect(estimateGameRating({ accuracy: 90, moves: 4, rating: 1500 })).toBeNull();
    });
});
