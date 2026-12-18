import { expect, test } from "vitest";
import { classificationKey } from "@/utils/classification/classify";
import { findBestReply, findMoveClassification } from "@/utils/classification/lookup";
import type { GameReport } from "@/utils/reports/format";
import type { ClassifiedMove } from "@/utils/classification/types";

test("live classifications fill in moves the report does not cover", () => {
    const move = { classification: "blunder", halfMoves: 7, fenAfter: "x" } as ClassifiedMove;
    const live = { [classificationKey(7, "x")]: move };
    expect(findMoveClassification({ active: null, live }, 7, "x")?.classification).toBe("blunder");
    expect(findMoveClassification({ active: null, live }, 8, "x")).toBeNull();
    expect(findMoveClassification({ active: null }, 7, "x")).toBeNull();
});

test("the best reply to a move comes from the position after it", () => {
    const move = { ply: 1, fenAfter: "a", classification: "blunder" } as ClassifiedMove;
    const active = {
        classified: [move],
        analysis: [{ best: [] }, { best: [{ uciMoves: ["d8a5", "e1f1"] }] }],
    } as unknown as GameReport;
    expect(findBestReply({ active }, move)).toBe("d8a5");
    const next = { fenBefore: "a", bestUci: "g7g5" } as ClassifiedMove;
    expect(findBestReply({ active: null, live: { k: next } }, move)).toBe("g7g5");
    expect(findBestReply({ active: null }, move)).toBeNull();
});
