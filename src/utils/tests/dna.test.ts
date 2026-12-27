import { test, expect } from "vitest";
import { INITIAL_FEN } from "chessops/fen";
import { dna, readLine, percent, history } from "@/utils/accounts/dna";
import type { Accuracy } from "@/utils/accounts/accuracy";
import type { Game } from "@/utils/accounts/stats";

const game = {
    is_player_white: true,
    report_hash: "h",
    clocks: Array(20).fill(42),
    time_control: "300+0",
    result: "Won",
} as Game;
const lines = new Map([
    ["h", readLine(INITIAL_FEN + "\ne2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6 d7c6 e1h1")],
]);
test("counts checks and captures once and distinguishes UCI castling from a capture", () => {
    const s = lines.get("h")!;
    expect(s.white.forcing).toEqual([3]);
    expect(s.black.forcing).toEqual([3]);
    expect(s.white.castle).toBe(true);
    expect(s.black.castle).toBe(false);
    expect(readLine(INITIAL_FEN + "\na1a8")).toBeNull();
    expect(readLine(INITIAL_FEN + "\ne2e4 f7f6 d1h5")!.white.attack).toBe(true);
});
test("incomplete games and absent evaluations are not zero scores", () => {
    const { values } = dna([{ ...game, clocks: [null] }], new Map(), lines);
    for (const v of Object.values(values)) expect(percent(v)).toBeNull();
});
test("only uses the account player's evaluations and consecutive replies", () => {
    const report = {
        patterns: {
            white: { classes: "9722-79-2", hadWinningPosition: true, hadLosingPosition: true },
            black: { classes: "2229", hadWinningPosition: false },
            phases: { endgame: { white: 81, black: 24 } },
        },
    } as unknown as Accuracy;
    const scores = new Map([["h", report]]);
    const { values: v } = dna([game], scores, lines);
    expect(percent(v.conversion)).toBe(100);
    expect(percent(v.defense)).toBe(100);
    expect(percent(v.endgame)).toBe(81);
    expect(percent(v.tactics)).toBe(100);
    expect(v.recovery).toEqual({ sum: 1, n: 3 });
    expect(percent(v.clock)).toBe(100);
    const other = dna([{ ...game, is_player_white: false }], scores, lines).values;
    expect(percent(other.tactics)).toBe(0);
    expect(percent(other.conversion)).toBeNull();
    expect(percent(other.endgame)).toBe(24);
});
test("history partitions all selected games chronologically without overlap", () => {
    const bins = history(
        Array.from({ length: 17 }, (_, i) => ({ ...game, date: String(i) })),
        new Map(),
        lines,
    );
    expect(bins.map((b) => [b.from, b.to, b.n])).toEqual([
        ["0", "4", 5],
        ["5", "10", 6],
        ["11", "16", 6],
    ]);
});
