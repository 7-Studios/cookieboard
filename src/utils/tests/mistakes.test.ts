import { expect, test } from "vitest";
import type { ClassifiedMove } from "../classification/types";
import type { GameReport } from "../reports/format";
import { reviewMistakes, scoreChange, sideScore, tryResult } from "../reports/mistakes";

const move = (ply: number, classification: ClassifiedMove["classification"]) =>
    ({ ply, color: ply % 2 ? "white" : "black", classification }) as ClassifiedMove;
const report = {
    classified: [move(1, "best"), move(2, "mistake"), move(3, "blunder"), move(4, "miss")],
} as GameReport;

test("only the player's mistakes, misses and blunders are reviewed", () => {
    expect(reviewMistakes(report, "black").map((m) => m.ply)).toEqual([2, 4]);
    expect(reviewMistakes(report, null).map((m) => m.ply)).toEqual([2, 3, 4]);
});

test("a tried move is judged by the best move, then by the engine", () => {
    const mistake = { san: "Nh6", bestSan: "d5" };
    expect(tryResult(mistake, "d5", null, false)).toBe("best");
    expect(tryResult(mistake, "Nh6", "mistake", false)).toBe("same");
    expect(tryResult(mistake, "c5", null, true)).toBe("checking");
    expect(tryResult(mistake, "c5", "excellent", false)).toBe("good");
    expect(tryResult(mistake, "c5", "inaccuracy", false)).toBe("wrong");
});

test("scores read from the mover's side", () => {
    expect(sideScore({ type: "cp", value: -450 }, "black")).toBe("4.5");
    expect(sideScore({ type: "mate", value: 3 }, "black")).toBe("−M3");
    expect(scoreChange({ type: "cp", value: -450 }, { type: "cp", value: -160 }, "black")).toBe(
        -2.9,
    );
    expect(scoreChange({ type: "mate", value: 2 }, { type: "cp", value: 0 }, "white")).toBeNull();
});
