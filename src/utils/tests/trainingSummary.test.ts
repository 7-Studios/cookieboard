import { expect, test } from "vitest";
import { positionKey, summarizeTraining } from "../accounts/trainingSummary";
import type { ClassifiedMove, Classification } from "../classification/types";
import type { GameReport } from "../reports/format";

const move = (
    ply: number,
    classification: Classification,
    accuracy: number,
    loss: number,
): ClassifiedMove =>
    ({
        ply,
        classification,
        accuracy,
        loss,
        color: ply % 2 ? "white" : "black",
        fenBefore: `position${ply} w - - 0 ${ply}`,
    }) as ClassifiedMove;

const report = {
    classified: [
        move(1, "blunder", 10, 50),
        move(2, "best", 100, 0),
        move(3, "mistake", 60, 15),
        move(4, "blunder", 0, 90),
        move(5, "blunder", 20, 40),
        move(7, "best", 100, 0),
    ],
} as unknown as GameReport;

test("only the player's own moves after the start of the training count", () => {
    const summary = summarizeTraining(report, "white", 2, []);
    expect(summary).toMatchObject({ aidedMoves: 0 });
    expect(summary.accuracy).toBeCloseTo(49.3, 1);
    expect(summary.unaided).toBeCloseTo(49.3, 1);
    expect(summary).toMatchObject({ mistakes: 1, blunders: 1 });
    expect(summary.moments.map((m) => m.ply)).toEqual([3, 5]);
    expect(summary.biggest?.ply).toBe(5);
});

test("moves played with help are told apart, whatever their move counters", () => {
    const summary = summarizeTraining(report, "white", 2, [positionKey("position7 w - - 9 40")]);
    expect(summary).toMatchObject({ aidedMoves: 1 });
    expect(summary.accuracy).toBeCloseTo(49.3, 1);
    expect(summary.unaided).toBeCloseTo(34.6, 1);
});

test("a training left before a move has nothing to grade", () => {
    expect(summarizeTraining(report, "white", 8, [])).toMatchObject({
        accuracy: null,
        moments: [],
        biggest: null,
    });
});
