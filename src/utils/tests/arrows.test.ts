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

    test("knight jumps use a single L-shaped fill in all eight directions", () => {
        expect(isKnightJump(-100, -200)).toBe(true);
        expect(isKnightJump(0, -200)).toBe(false);
        for (const dx of [-200, -100, 100, 200]) {
            for (const dy of [300 - Math.abs(dx), Math.abs(dx) - 300]) {
                const svg = arrowSvg(dx, dy, "#48C1F9", "primary", 0.64);
                expect(svg.match(/<polygon/g)).toHaveLength(1);
                expect(svg).not.toContain("<g");
                expect(svg).toContain('fill-opacity="0.64"');
                const points = svg.match(/points="([^"]+)"/)?.[1].split(" ");
                expect(points).toHaveLength(9);
                const x = dx + (Math.abs(dx) === 100 ? 14 * Math.sign(dx) : 0);
                const y = dy + (Math.abs(dy) === 100 ? 14 * Math.sign(dy) : 0);
                expect(points?.[4]).toBe(`${50 + x},${50 + y}`);
            }
        }
        expect(arrowSvg(0, -200, "#FFAA00").match(/<polygon/g)).toHaveLength(1);
    });

    test("the right-drag knight has the same shaft and arrowhead as a straight arrow", () => {
        const [arrow] = stylizeShapes([{ orig: "c2", dest: "a1", brush: "green" }], "white", true);
        expect(arrow.customSvg?.html).toContain(
            'points="14,39 -161,39 -161,114 -176,114 -150,150 -124,114 -139,114 -139,61 14,61"',
        );
    });

    test("manual tips reach the exact center, including short arrows and knight jumps", () => {
        for (const orientation of ["white", "black"] as const) {
            for (const dest of ["e5", "d5", "f6", "c5", "f2", "g3"] as const) {
                const [dx, dy] = screenDelta("e4", dest, orientation);
                const [arrow] = stylizeShapes(
                    [{ orig: "e4", dest, brush: "green" }],
                    orientation,
                    true,
                );
                const points = arrow.customSvg!.html.match(/points="([^"]+)"/)![1].split(" ");
                expect(points[isKnightJump(dx, dy) ? 4 : 3]).toBe(`${50 + dx},${50 + dy}`);
            }
        }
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
