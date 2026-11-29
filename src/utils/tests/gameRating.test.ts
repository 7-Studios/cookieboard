import { describe, expect, test } from "vitest";
import {
    averageLoss,
    estimateGameRating,
    MAX_RATING,
    MAX_SWING,
    MIN_RATING,
    ratingFromLoss,
    TYPICAL_LOSS,
    typicalLoss,
} from "@/utils/classification/gameRating";

describe("game rating estimate", () => {
    test("typical loss falls as the rating rises", () => {
        for (let i = 1; i < TYPICAL_LOSS.length; i++) {
            expect(TYPICAL_LOSS[i][0]).toBeGreaterThan(TYPICAL_LOSS[i - 1][0]);
            expect(TYPICAL_LOSS[i][1]).toBeLessThan(TYPICAL_LOSS[i - 1][1]);
        }
        expect(ratingFromLoss(typicalLoss(1500))).toBeCloseTo(1500, 0);
    });

    // chess.com references: [player, PGN rating, our average loss, moves, chess.com].
    const REFERENCES = [
        ["luk7otemido vs aichessalt", 588, 0.74, 50, 1300],
        ["aichessalt vs luk7otemido", 503, 1.7, 49, 800],
        ["luk7otemido vs yoyo9761321", 889, 5.16, 10, 1000],
        ["yoyo9761321 vs luk7otemido", 712, 9.75, 9, 300],
        ["GalinhaPulaPula vs MISTERSAFSA", 268, 1.45, 32, 1000],
        ["MISTERSAFSA vs GalinhaPulaPula", 254, 3.0, 31, 450],
        ["Evyy007 vs luk7otemido", 579, 8.74, 39, 100],
        ["luk7otemido vs Evyy007", 761, 7.6, 38, 500],
    ] as const;

    test.each(REFERENCES)("%s: within 250 of chess.com", (_, rating, meanLoss, moves, chessCom) => {
        const estimate = estimateGameRating({ meanLoss, moves, rating })!;
        expect(Math.abs(estimate - chessCom)).toBeLessThanOrEqual(250);
    });

    test("RMS error over the chess.com references stays small", () => {
        const errors = REFERENCES.map(
            ([, rating, meanLoss, moves, chessCom]) =>
                estimateGameRating({ meanLoss, moves, rating })! - chessCom,
        );
        const rms = Math.sqrt(errors.reduce((a, e) => a + e * e, 0) / errors.length);
        expect(rms).toBeLessThan(140);
    });

    test("move quality only: a winner can end up below his rating", () => {
        // luk7otemido won against Evyy007 but chess.com gave him 500 for a 761 rating.
        expect(estimateGameRating({ meanLoss: 7.6, moves: 38, rating: 761 })!).toBeLessThan(761);
    });

    test("one game moves the estimate at most MAX_SWING from the PGN rating", () => {
        expect(estimateGameRating({ meanLoss: 0, moves: 40, rating: 100 })!).toBeLessThanOrEqual(
            100 + MAX_SWING,
        );
        expect(estimateGameRating({ meanLoss: 40, moves: 40, rating: 1000 })).toBe(
            1000 - MAX_SWING,
        );
    });

    test("short games are not damped", () => {
        const long = estimateGameRating({ meanLoss: 9, moves: 40, rating: 700 })!;
        const short = estimateGameRating({ meanLoss: 9, moves: 9, rating: 700 })!;
        expect(short).toBe(long);
    });

    test("without a rating the average loss is read through the table", () => {
        expect(estimateGameRating({ meanLoss: 4.6, moves: 30 })).toBe(1200);
        expect(estimateGameRating({ meanLoss: 9, moves: 30 })).toBe(MIN_RATING);
        expect(estimateGameRating({ meanLoss: 0.2, moves: 30 })).toBe(MAX_RATING);
    });

    test("average loss ignores moves without a score", () => {
        expect(averageLoss([1, null, 3])).toBe(2);
        expect(averageLoss([null])).toBeNull();
    });

    test("too few moves gives no estimate", () => {
        expect(estimateGameRating({ meanLoss: 1, moves: 4, rating: 1500 })).toBeNull();
    });
});
