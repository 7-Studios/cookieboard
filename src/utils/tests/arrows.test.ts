import { describe, expect, test } from "vitest";
import {
    ARROW_COLORS,
    arrowSvg,
    brushColor,
    isKnightJump,
    screenDelta,
    stylizeShapes,
} from "@/chessground/arrows";

describe("chess.com-style arrows", () => {
    test("screen delta follows the board orientation", () => {
        expect(screenDelta("e2", "e4", "white")).toEqual([0, -200]);
        expect(screenDelta("e2", "e4", "black")).toEqual([-0, 200]);
        expect(screenDelta("g1", "f3", "white")).toEqual([-100, -200]);
    });

    test("knight jumps become L-shaped arrows (two polygons)", () => {
        expect(isKnightJump(-100, -200)).toBe(true);
        expect(isKnightJump(0, -200)).toBe(false);
        expect(arrowSvg(-100, -200, "#FFAA00").match(/<polygon/g)).toHaveLength(2);
        expect(arrowSvg(0, -200, "#FFAA00").match(/<polygon/g)).toHaveLength(1);
    });

    test("secondary arrows are more transparent", () => {
        expect(arrowSvg(0, -200, "#FFAA00", "primary")).toContain('opacity="0.8"');
        expect(arrowSvg(0, -200, "#FFAA00", "secondary")).toContain('opacity="0.5"');
    });

    test("right-click brushes map to chess.com colors", () => {
        expect(brushColor("green")).toBe(ARROW_COLORS.orange);
        expect(brushColor("red")).toBe(ARROW_COLORS.red);
        expect(brushColor("blue")).toBe(ARROW_COLORS.blue);
        expect(brushColor("yellow")).toBe(ARROW_COLORS.green);
        expect(brushColor(undefined)).toBe(ARROW_COLORS.orange);
    });

    test("stylizeShapes converts arrows and circles and keeps custom shapes", () => {
        const custom = { orig: "a1" as const, customSvg: { html: "<g/>" } };
        const out = stylizeShapes(
            [
                { orig: "e2", dest: "e4", brush: "green" },
                { orig: "e2", dest: "e4", brush: "green" },
                { orig: "d4", brush: "red" },
                custom,
            ],
            "white",
        );
        expect(out).toHaveLength(3);
        expect(out[0].brush).toBeUndefined();
        expect(out[0].customSvg?.html).toContain(ARROW_COLORS.orange);
        expect(out[1].customSvg?.html).toContain("<rect");
        expect(out[1].below).toBe(true);
        expect(out[2]).toBe(custom);
    });
});
