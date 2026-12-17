import { expect, test } from "vitest";
import { reportScore } from "@/utils/reports/positionScore";
import type { GameReport } from "@/utils/reports/format";

const score = (value: number) => ({ value: { type: "cp" as const, value }, wdl: null });
const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const report = {
    analysis: [{ best: [{ score: score(20) }] }, { best: [{ score: score(35) }] }, { best: [] }],
    classified: [
        { ply: 1, halfMoves: 1, fenBefore: start, scoreAfter: score(35).value },
        { ply: 2, halfMoves: 2, fenBefore: "x", scoreAfter: { type: "mate", value: 1 } },
    ],
} as unknown as GameReport;

test("the eval bar reads the open report when the tree has no score", () => {
    const [first, second] = report.classified;
    expect(reportScore(report, first, { halfMoves: 1, fen: "a" })).toEqual(score(35));
    expect(reportScore(report, second, { halfMoves: 2, fen: "b" })).toEqual({
        value: { type: "mate", value: 1 },
        wdl: null,
    });
    expect(reportScore(report, null, { halfMoves: 0, fen: start })).toEqual(score(20));
    expect(reportScore(report, null, { halfMoves: 4, fen: "other" })).toBeNull();
    expect(reportScore(null, first, { halfMoves: 1, fen: "a" })).toBeNull();
});
