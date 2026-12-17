import { expect, test, vi } from "vitest";
import { parseSquare } from "chessops";
vi.mock("@/chessground/Chessground", () => ({ Chessground: () => null }));
import { isBest } from "@/components/home/PersonalCardPanels/StatsPractice";
import { matchGame } from "@/utils/accounts/openGame";
import type { Game } from "@/utils/accounts/stats";
import type { NormalizedGame } from "@/bindings";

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
