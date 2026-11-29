import { describe, expect, test } from "vitest";
import {
    binProbabilities,
    informativeLossBins,
    likelihoodGameRating,
    lossBin,
    MIN_INFORMATIVE_WITH_RATING,
    MIN_INFORMATIVE_WITHOUT_RATING,
} from "@/utils/classification/gameRatingModel";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("likelihood game rating", () => {
    test("bin probabilities sum to 1 and big losses get rarer as the rating rises", () => {
        for (const r of [400, 1500, 2500]) {
            expect(binProbabilities(r).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
        }
        const big = (r: number) => binProbabilities(r).at(-1)!;
        expect(big(2400)).toBeLessThan(big(1500));
        expect(big(1500)).toBeLessThan(big(600));
        expect(binProbabilities(2400)[0]).toBeGreaterThan(binProbabilities(600)[0]);
    });

    test("loss bins", () => {
        expect(lossBin(0)).toBe(0);
        expect(lossBin(3)).toBe(2);
        expect(lossBin(80)).toBe(6);
    });

    test("cleaner moves give a higher estimate; the ± shrinks with more moves", () => {
        const clean = likelihoodGameRating(Array(30).fill(0))!;
        const sloppy = likelihoodGameRating(Array(30).fill(5))!;
        expect(clean.rating).toBeGreaterThan(sloppy.rating);
        const mixed = (n: number) => Array.from({ length: n }, (_, i) => i % 4);
        expect(likelihoodGameRating(mixed(40))!.sd).toBeLessThan(
            likelihoodGameRating(mixed(10))!.sd,
        );
    });

    test("the PGN rating pulls the estimate and lets few moves count", () => {
        const bins = [0, 1, 2, 3];
        expect(bins.length).toBeGreaterThanOrEqual(MIN_INFORMATIVE_WITH_RATING);
        expect(bins.length).toBeLessThan(MIN_INFORMATIVE_WITHOUT_RATING);
        expect(likelihoodGameRating(bins)).toBeNull();
        const low = likelihoodGameRating(bins, 800, "lichess-blitz")!;
        const high = likelihoodGameRating(bins, 2000, "lichess-blitz")!;
        expect(high.rating).toBeGreaterThan(low.rating);
    });

    test("results read on the game's own pool", () => {
        const bins = Array(20).fill(1);
        const lichess = likelihoodGameRating(bins, 1400, "lichess-blitz")!;
        const chessCom = likelihoodGameRating(bins, 900, "chesscom-blitz")!;
        // chess.com blitz 900 is Lichess blitz 1360: about the same game, lower number.
        expect(chessCom.rating).toBeLessThan(lichess.rating);
    });

    test("informative moves skip book, opening, decided and forced positions", () => {
        const move = (i: number, extra = {}) => ({
            color: (i % 2 === 0 ? "white" : "black") as "white" | "black",
            classification: "good" as const,
            fenBefore: START,
            winBefore: 50,
            loss: 3,
            ...extra,
        });
        const cp = (value: number) => ({ score: { value: { type: "cp" as const, value } } });
        const classified = Array.from({ length: 20 }, (_, i) => move(i));
        const analysis = classified.map(() => ({ best: [cp(0), cp(-10)] }));
        classified[10] = move(10, { classification: "book" });
        analysis[12] = { best: [cp(900), cp(800)] }; // decided
        analysis[14] = { best: [cp(0), cp(-600)] }; // only good move
        // White moves at plies 0..18 step 2; plies < 8 are the opening.
        expect(informativeLossBins(classified, analysis, "white")).toEqual([2, 2, 2]);
    });
});
