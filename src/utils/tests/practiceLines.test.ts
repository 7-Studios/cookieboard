import { expect, test } from "vitest";
import type { BestMoves } from "@/bindings";
import { followUps, lineTrade, whyWrong } from "@/utils/accounts/practiceLines";
import type { Example } from "@/utils/accounts/weaknesses";

type Value = BestMoves["score"]["value"];
const report = (...lines: [Value, string][]) => ({
    analysis: lines.map(([value, moves]) => ({
        best: [{ score: { value }, uciMoves: moves.split(" ") } as BestMoves],
        novelty: false,
        is_sacrifice: false,
    })),
});
const cp = (value: number): Value => ({ type: "cp", value });
const mate = (value: number): Value => ({ type: "mate", value });
const error = (fen: string, uci: string) => ({ fen, uci, ply: 1 }) as Example;

test("the material lost is counted once the captures are over", () => {
    // The queen takes a defended pawn and is taken back; Black then gets a second pawn.
    const fen = "3q1rk1/p4pbp/b3p1p1/P2pP3/3N4/1P2P3/6PP/R2Q2K1 b - - 0 20";
    expect(lineTrade(fen, ["d8a5", "a1a5", "g7e5"], "black", -1)).toEqual({
        lost: ["queen"],
        won: ["pawn", "pawn"],
        plies: 3,
    });
    // An even trade loses nothing, and a line cut in the middle of one says nothing.
    const even = "4k3/8/2n5/3p4/8/5N2/3P4/4K3 w - - 0 1";
    expect(lineTrade(even, ["f3d4", "c6d4"], "white", -1)).toMatchObject({ lost: ["knight"] });
    const trade = "4k3/8/2n5/4p3/3P4/5N2/8/4K3 w - - 0 1";
    expect(lineTrade(trade, ["d4e5", "c6e5", "f3e5"], "white", -1)).toBeNull();
    expect(lineTrade(trade, ["d4e5", "c6e5"], "white", -1)).toBeNull();
});

test("a queen lost for a knight is told with both pieces", () => {
    const fen = "4k3/8/2p5/3n4/8/8/8/3QK3 w - - 0 1";
    const why = whyWrong(report([cp(500), "d1d4"], [cp(-300), "c6d5"]), error(fen, "d1d5"));
    expect(why?.reason).toEqual({
        kind: "loses",
        trade: { lost: ["queen"], won: ["knight"], plies: 2 },
    });
    expect(why?.steps.map((s) => s.san)).toEqual(["Qxd5", "cxd5"]);
});

test("allowed and missed mates and missed captures are told apart", () => {
    const back = "3r2k1/5ppp/8/8/8/8/4RPPP/6K1 w - - 0 1";
    const allows = whyWrong(report([cp(0), "g2g3"], [mate(-1), "d8d1"]), error(back, "e2a2"));
    expect(allows).toMatchObject({ reason: { kind: "allowsMate", moves: 1 }, missed: false });
    const missing = "6k1/5ppp/8/8/8/8/4RPPP/6K1 w - - 0 1";
    const misses = whyWrong(report([mate(1), "e2e8"], [cp(500), "g7g6"]), error(missing, "h2h3"));
    expect(misses).toMatchObject({ reason: { kind: "missesMate", moves: 1 }, missed: true });
    const hanging = "4k3/8/8/3r4/8/8/8/3QK3 w - - 0 1";
    const free = whyWrong(report([cp(900), "d1d5 e8e7"], [cp(0), "d5d1"]), error(hanging, "e1f2"));
    // Losing the queen weighs more than the rook that was there to take.
    expect(free?.reason).toMatchObject({ kind: "loses", trade: { lost: ["queen"] } });
    const kept = whyWrong(report([cp(900), "d1d5 e8e7"], [cp(0), "d5e5"]), error(hanging, "d1c1"));
    expect(kept).toMatchObject({ reason: { kind: "misses", trade: { won: ["rook"] } } });
});

test("only moves with a clear purpose are asked for after the first", () => {
    const quiet = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    expect(followUps(report([cp(30), "e2e4 e7e5 g1f3"]), error(quiet, "a2a3"))).toEqual([]);
    // A fork: the king moves and the rook falls.
    const fork = "r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1";
    const plan = followUps(report([cp(300), "d5c7 e8d7 c7a8 d7c6"]), error(fork, "d5e3"));
    expect(plan.map((f) => [f.reply.san, f.own.san])).toEqual([["Kd7", "Nxa8"]]);
});
