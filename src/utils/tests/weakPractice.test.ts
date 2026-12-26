import { expect, test, vi } from "vitest";
import { parseSquare } from "chessops";
vi.mock("@/chessground/Chessground", () => ({ Chessground: () => null }));
import { clockAt } from "@/components/home/PersonalCardPanels/StatsPractice";
import { afterBest, isBest } from "@/utils/accounts/practiceLines";
import { matchGame } from "@/utils/accounts/openGame";
import type { Game } from "@/utils/accounts/stats";
import type { NormalizedGame } from "@/bindings";
import { formatDayMonthYear } from "@/utils/format";

test("the best move is recognised in either castling notation", () => {
    const fen = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    const sq = (s: string) => parseSquare(s as "e1")!;
    expect(isBest(fen, { from: sq("e1"), to: sq("g1") }, "e1h1")).toBe(true);
    expect(isBest(fen, { from: sq("e1"), to: sq("h1") }, "e1g1")).toBe(true);
    expect(isBest(fen, { from: sq("e1"), to: sq("f1") }, "e1g1")).toBe(false);
});

test("finds the stored game by opponent and time", () => {
    const game = {
        opponent: "Rival",
        is_player_white: true,
        utc_time: "10:05:00",
    } as Game;
    const stored = (id: number, black: string, time: string) =>
        ({ id, white: "Me", black, time }) as NormalizedGame;
    expect(
        matchGame(game, [stored(1, "Rival", "09:00:00"), stored(2, "rival", "10:05:00")])?.id,
    ).toBe(2);
    expect(matchGame(game, [stored(3, "Other", "10:05:00")])).toBeNull();
});

test("the best move stays on the board, with castling marked where the king lands", () => {
    const sq = (s: string) => parseSquare(s as "e1")!;
    const castle = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    expect(afterBest(castle, "e1h1")).toMatchObject({ from: sq("e1"), to: sq("g1") });
    expect(afterBest(castle, "e1c1")).toMatchObject({ from: sq("e1"), to: sq("c1") });
    const check = afterBest("1k6/8/8/8/8/8/4Q3/7K w - - 0 1", "e2e5");
    expect(check).toMatchObject({ to: sq("e5"), turn: "black", check: true });
    expect(check?.fen).toContain("1k6/8/8/4Q3/");
    expect(afterBest(castle, null)).toBeNull();
});

test("the clock at an error is the player's own after that move", () => {
    const game = { clocks: [180, 171.5, null] } as Game;
    expect(clockAt({ game, ply: 1 })).toBe(180);
    expect(clockAt({ game, ply: 3 })).toBe(171.5);
    expect(clockAt({ game, ply: 4 })).toBe(171.5);
    expect(clockAt({ game, ply: 5 })).toBeNull();
    expect(clockAt({ game, ply: 9 })).toBeNull();
});

test("game dates read day/month/year", () => {
    expect(formatDayMonthYear("2026-12-24")).toBe("24/12/2026");
    expect(formatDayMonthYear("2026.12.24")).toBe("24/12/2026");
    expect(formatDayMonthYear("????.??.??")).toBe("????.??.??");
});
