import { expect, test } from "vitest";
import type { Score } from "@/bindings";
import { strategicHint } from "../hints";

const cp = (value: number): Score => ({ value: { type: "cp", value }, wdl: null });
const mate = (value: number): Score => ({ value: { type: "mate", value }, wdl: null });
const hint = (fen: string, uciMoves: string[], score = cp(30)) =>
    strategicHint(fen, { uciMoves, score });

test.each([
    ["a mate in one", "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", ["a1a8"], mate(1), "MateNext"],
    ["the same for black", "r5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1", ["a8a1"], mate(-1), "MateNext"],
    ["being mated", "r5k1/8/8/8/8/8/5PPP/6K1 w - - 0 1", ["h2h3"], mate(-5), "Defend"],
    ["the only move", "k7/8/8/8/8/8/1r6/K7 w - - 0 1", ["a1b2"], cp(0), "Only"],
    ["a free piece", "4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1", ["d1d5"], cp(500), "HangingPiece"],
    [
        "a fork with check",
        "r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1",
        ["b5c7", "e8d7", "c7a8"],
        cp(300),
        "CheckThreat",
    ],
    [
        "a pawn that attacks two pieces",
        "r1bqkb1r/pppp1ppp/2n5/4p3/2B1Q3/5N2/PPPP1PPP/RNB1K2R b KQkq - 0 5",
        ["d7d5"],
        cp(400),
        "Fork",
    ],
    ["a promotion", "8/P7/8/8/8/8/k7/7K w - - 0 1", ["a7a8q"], cp(900), "Promote"],
    ["a mate to stop", "r5k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1", ["g2g3"], cp(-500), "MateThreat"],
    [
        "castling",
        "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
        ["e1h1"],
        cp(30),
        "KingSafety",
    ],
    [
        "castling as Stockfish writes it",
        "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
        ["e1g1"],
        cp(30),
        "KingSafety",
    ],
    [
        "development",
        "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
        ["g1f3"],
        cp(30),
        "Develop",
    ],
    [
        "a pawn move at the start",
        "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        ["e2e4"],
        cp(30),
        "Pawn",
    ],
] as const)("%s", (_, fen, moves, score, expected) => {
    expect(hint(fen, [...moves], score)).toBe(expected);
});

test("a move that is not legal, or none, never breaks the hint", () => {
    expect(hint("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", ["e2e5"])).toBe(
        "Improve",
    );
    expect(hint("not a position", [])).toBe("Improve");
});
