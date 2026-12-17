import { expect, test } from "vitest";
import { errorTheme } from "@/utils/reports/themes";
import type { BestMoves, ScoreValue } from "@/bindings";

const line = (uci: string, score: ScoreValue = { type: "cp", value: 0 }): BestMoves => ({
    nodes: 1,
    depth: 10,
    multipv: 1,
    nps: 1,
    score: { value: score, wdl: null },
    uciMoves: [uci],
    sanMoves: [],
});
const move = (
    fenBefore: string,
    fenAfter: string,
    uci: string,
    bestUci: string,
    scoreAfter: ScoreValue | null = { type: "cp", value: 0 },
) => ({
    fenBefore,
    fenAfter,
    uci,
    san: "",
    bestUci,
    bestSan: "",
    classification: "blunder" as const,
    color: "white" as const,
    scoreAfter,
});

test("a piece left where it can be taken for free is a hanging piece", () => {
    // White moves the knight to d5, where the black queen on d8 takes it for free.
    const before = "3qk3/8/8/8/8/2N5/8/4K3 w - - 0 1";
    const after = "3qk3/8/8/3N4/8/8/8/4K3 b - - 1 1";
    expect(errorTheme(move(before, after, "c3d5", "c3e4"), line("c3e4"), line("d8d5"))).toBe(
        "hanging",
    );
});

test("mates allowed and missed come first", () => {
    const fen = "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1";
    expect(
        errorTheme(
            move(fen, fen, "a1a2", "a1a8", { type: "cp", value: 0 }),
            line("a1a8", { type: "mate", value: 1 }),
            line("g8f8"),
        ),
    ).toBe("missedMate");
    expect(
        errorTheme(
            move(fen, fen, "a1a2", "a1a3", { type: "mate", value: -2 }),
            line("a1a3"),
            line("g8f8"),
        ),
    ).toBe("allowedMate");
});

test("a capture of a free piece the player did not play is missed material", () => {
    // The black rook on d5 is undefended; White plays a king move instead of Qxd5.
    const before = "4k3/8/8/3r4/8/8/3Q4/4K3 w - - 0 1";
    const after = "4k3/8/8/3r4/8/8/3Q4/5K2 b - - 1 1";
    expect(errorTheme(move(before, after, "e1f1", "d2d5"), line("d2d5"), line("e8e7"))).toBe(
        "missedMaterial",
    );
});
