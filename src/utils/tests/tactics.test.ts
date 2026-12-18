import { expect, test } from "vitest";
import {
    ARROW_COLORS,
    squareHighlightOf,
    squareHighlightSvg,
    stylizeShapes,
    tacticShapes,
} from "@/chessground/arrows";
import { missedTactic } from "@/utils/reports/tactics";

function preview(fenBefore: string, bestUci: string, bestSan: string) {
    return missedTactic({ fenBefore, bestUci, bestSan, classification: "miss", uci: "", san: "" });
}

test("Nxf7 previews both targets from the original position in both orientations", () => {
    const fork = preview(
        "r1bqk2r/pp1p1pbp/2n1p1p1/4P1Nn/2Bp1B2/5Q2/PPP2PPP/RN2K2R w KQkq - 1 9",
        "g5f7",
        "Nxf7",
    )!;
    expect(fork.kind).toBe("fork");
    expect(fork.fen).toContain("pp1p1Nbp");
    expect(fork.targets.map((x) => x.square)).toEqual(["d8", "h8"]);
    const white = tacticShapes(fork, "white"),
        black = tacticShapes(fork, "black");
    expect(white.slice(2).map((x) => [x.orig, x.dest])).toEqual([
        ["f7", "d8"],
        ["f7", "h8"],
    ]);
    expect(white[2].customSvg?.html).not.toBe(black[2].customSvg?.html);
    expect(white.slice(2).every((x) => x.customSvg?.html.includes(ARROW_COLORS.orange))).toBe(true);
    expect(white.filter((x) => x.below).map((x) => x.orig)).toEqual(["d8", "h8"]);
});
test("a bishop pin ends at the king and a rook pin can end at a queen", () => {
    const pin = preview("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1", "f1b5", "Bb5")!;
    expect(pin.kind).toBe("pin");
    expect(pin.targets).toEqual([
        { square: "c6", role: "knight" },
        { square: "e8", role: "king" },
    ]);
    expect(tacticShapes(pin, "white")).toMatchObject([
        { orig: "c6", below: true },
        { orig: "b5", dest: "c6" },
    ]);
    const relative = preview("3q3k/8/8/8/3n4/8/8/R5K1 w - - 0 1", "a1d1", "Rd1")!;
    expect(relative.kind).toBe("pin");
    expect(relative.targets[1]).toEqual({ square: "d8", role: "queen" });
});
test("rejects extra blockers, a free capture of the attacker and illegal alternatives", () => {
    expect(preview("4k3/3p4/2n5/8/8/8/8/4KB2 w - - 0 1", "f1b5", "Bb5")).toBeNull();
    expect(preview("3q3k/8/8/8/3r4/8/8/R5K1 w - - 0 1", "a1d1", "Rd1")).toBeNull();
    expect(preview("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1", "f1c5", "Bc5")).toBeNull();
});
test("right-click squares reproduce the two sampled tones without changing arrow colors", () => {
    const [square, arrow] = stylizeShapes(
        [
            { orig: "e4", brush: "green" },
            { orig: "e4", dest: "e5", brush: "green" },
        ],
        "white",
    );
    expect(arrow.customSvg?.html).toContain(ARROW_COLORS.orange);
    const [, hex, alpha] = square.customSvg!.html.match(/fill="#(\w+)" opacity="([\d.]+)"/)!;
    const blend = (base: number[]) =>
        base.map((v, i) =>
            Math.round(
                v * (1 - Number(alpha)) + Number(alpha) * parseInt(hex.slice(i * 2, i * 2 + 2), 16),
            ),
        );
    expect(blend([237, 214, 176])).toEqual([236, 122, 100]);
    expect(blend([185, 135, 97])).toEqual([225, 105, 83]);
});

test("square highlights carry their name for the 2D board's square classes", () => {
    const red = stylizeShapes([{ orig: "e4", brush: "red" }], "white")[0];
    expect(squareHighlightOf(red)).toBe("red");
    const target = {
        orig: "e4",
        below: true,
        customSvg: { html: squareHighlightSvg("#FFAA00", 0.5) },
    };
    expect(squareHighlightOf(target as never)).toBe("target");
    expect(squareHighlightOf({ orig: "e4" })).toBeUndefined();
});
