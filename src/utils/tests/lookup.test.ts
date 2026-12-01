import { expect, test } from "vitest";
import { classificationKey } from "@/utils/classification/classify";
import { findMoveClassification } from "@/utils/classification/lookup";
import type { ClassifiedMove } from "@/utils/classification/types";

test("live classifications fill in moves the report does not cover", () => {
    const move = { classification: "blunder", halfMoves: 7, fenAfter: "x" } as ClassifiedMove;
    const live = { [classificationKey(7, "x")]: move };
    expect(findMoveClassification({ active: null, live }, 7, "x")?.classification).toBe("blunder");
    expect(findMoveClassification({ active: null, live }, 8, "x")).toBeNull();
    expect(findMoveClassification({ active: null }, 7, "x")).toBeNull();
});
