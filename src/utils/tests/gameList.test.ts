import { describe, expect, test } from "vitest";
import type { Game } from "@/utils/accounts/stats";
import { ratingDays } from "@/utils/accounts/stats";
import { finalPosition, playedAt, ratingChanges } from "@/utils/gameDisplay";
import { winCurve } from "@/utils/reports/latest";
import { smoothPath } from "@/utils/smoothPath";

const game = (id: number, elo: number, tc = "180+2") => ({
    id,
    white: "Me",
    black: "Rival",
    white_elo: elo,
    black_elo: 1000,
    time_control: tc,
});

describe("games list", () => {
    test("rating changes compare neighboring games of one speed", () => {
        const games = [game(5, 321), game(4, 760, "600"), game(3, 313), game(2, 321), game(1, 900)];
        // chess.com: the rating after the game.
        expect([...ratingChanges(games, "me", false)]).toEqual([
            [5, 8],
            [3, -8],
        ]);
        // Lichess: the rating before it, so the newest game is not known yet.
        expect([...ratingChanges(games, "me", true)]).toEqual([
            [3, 8],
            [2, -8],
        ]);
    });

    test("the last move is known, castling included", () => {
        const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
        const last = (moves: string) => finalPosition({ fen: start, moves })?.lastMove;
        expect(last("1. e4 *")).toEqual(["e2", "e4"]);
        expect(last("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O *")).toEqual(["e1", "g1"]);
        expect(last("*")).toBeNull();
    });

    test("play time comes from the UTC date and time", () => {
        expect(playedAt({ date: "2026.12.24", time: "05:58:00" })?.toISOString()).toBe(
            "2026-12-24T05:58:00.000Z",
        );
        expect(playedAt({ date: "????.??.??", time: null })).toBeNull();
    });

    test("the win curve is White's and marks serious errors", () => {
        const move = (color: string, winAfter: number | null, classification: string) =>
            ({
                color,
                winAfter,
                classification,
                san: "Rxf7",
                fenBefore: "8/8/8/8/8/8/8/8 b - - 0 12",
            }) as never;
        const curve = winCurve({
            classified: [move("white", 55, "best"), move("black", 20, "blunder")],
        });
        expect(curve.white).toEqual([50, 55, 80]);
        expect(curve.errors).toEqual([
            { ply: 2, color: "black", kind: "blunder", label: "12... Rxf7" },
        ]);
    });

    test("the smooth line passes through the points without overshooting", () => {
        const path = smoothPath([
            [0, 50],
            [30, 10],
            [60, 10],
            [90, 80],
        ]);
        expect(path.startsWith("M0 50C")).toBe(true);
        const ys = [...path.matchAll(/ (-?[\d.]+)(?=[C ]|$)/g)].map((m) => Number(m[1]));
        expect(path.endsWith("90 80")).toBe(true);
        expect(ys.length).toBeGreaterThan(3);
        expect(smoothPath([[5, 5]])).toBe("M5 5");
        // Flat between equal points.
        expect(path).toContain("C40 10 50 10 60 10");
    });

    test("rating days keep the last rating on days without games", () => {
        const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();
        const games = [
            { at: at(1), player_elo: 300 },
            { at: at(20, 10), player_elo: 310 },
            { at: at(20, 11), player_elo: 320 },
            { at: at(22), player_elo: 305 },
        ] as Game[];
        const r = ratingDays(games, at(24), 5);
        expect(r.points.map((p) => p.rating)).toEqual([320, 320, 305, 305, 305]);
        expect(r.points.map((p) => p.games)).toEqual([2, 0, 1, 0, 0]);
        expect(r).toMatchObject({ change: 5, last: 305, peak: 320, played: 3 });
        // No game before the window: unknown until the first one.
        const late = ratingDays(games.slice(3), at(24), 5);
        expect(late.points.map((p) => p.rating)).toEqual([null, null, 305, 305, 305]);
        expect(late.change).toBe(0);
    });
});
