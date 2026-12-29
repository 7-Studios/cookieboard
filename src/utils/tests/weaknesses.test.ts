import { expect, test } from "vitest";
import type { Game } from "@/utils/accounts/stats";
import type { Accuracy } from "@/utils/accounts/accuracy";
import type { ErrorMove } from "@/bindings";
import {
    bySpeed,
    lowClock,
    seriesTrend,
    rushedMove,
    smooth,
    tiltContext,
    tiltReason,
    trend,
    weaknesses,
} from "@/utils/accounts/weaknesses";

const game = (i: number, over: Partial<Game> = {}): Game => ({
    file: "a",
    site: "Chess.com",
    player: "Player",
    speed: "blitz",
    date: "2026-01-01",
    utc_time: "10:00:00",
    time_control: "300",
    report_hash: String(i),
    player_elo: 1200,
    opponent: "Opponent",
    opponent_elo: 1200,
    opening: "Italian Game: Giuoco Piano",
    is_player_white: i % 2 === 0,
    result: "Won",
    at: i * 600000,
    elapsed: 240,
    clocks: [],
    ...over,
});
type Side = {
    blunder?: number;
    miss?: number | null;
    missedTactics?: number;
    winning?: boolean;
    errors?: number[];
    phases?: [number, number, number | null];
    mistakes?: ErrorMove[] | null;
};
function score(s: Side): Accuracy {
    const pattern = {
        moves: 30,
        meanLoss: 3,
        averageCpLoss: 40,
        counts: {
            blunder: s.blunder ?? 0,
            mistake: 0,
            miss: s.miss === undefined ? 0 : s.miss,
            inaccuracy: 0,
        },
        errors: s.errors ?? [],
        final_win: null,
        missedTactics: s.missedTactics ?? 0,
        hadWinningPosition: s.winning ?? false,
        hadLosingPosition: false,
        mistakes: s.mistakes === undefined ? null : s.mistakes,
        classes: null,
    };
    const [opening, middlegame, endgame] = s.phases ?? [84, 82, 81];
    const both = (v: number | null) => ({ white: v, black: v });
    return {
        white: 80,
        black: 80,
        patterns: {
            white: pattern,
            black: pattern,
            classifier: 2,
            phases: {
                opening: both(opening),
                middlegame: both(middlegame),
                endgame: both(endgame),
            },
        },
    };
}
const scoresFor = (games: Game[], side: (i: number) => Side) =>
    new Map(games.map((g, i) => [g.report_hash!, score(side(i))]));
const kinds = (r: ReturnType<typeof weaknesses>) => r.findings.map((f) => f.kind);

test("a clean sample has no findings, and few analyses give no report-based ones", () => {
    const games = Array.from({ length: 20 }, (_, i) => game(i));
    expect(
        weaknesses(
            games,
            scoresFor(games, () => ({})),
        ).findings,
    ).toEqual([]);
    const few = scoresFor(games.slice(0, 5), () => ({ blunder: 3, phases: [90, 60, 50] }));
    const r = weaknesses(games, few);
    expect(r.analyzed).toBe(5);
    expect(kinds(r)).toEqual([]);
});

test("finds the weakest phase, blunders, misses and thrown wins", () => {
    const games = Array.from({ length: 20 }, (_, i) => game(i, { result: i < 8 ? "Lost" : "Won" }));
    const r = weaknesses(
        games,
        scoresFor(games, (i) => ({
            blunder: i % 3 ? 1 : 0,
            miss: 1,
            winning: i < 10,
            phases: [88, 80, 70],
        })),
    );
    const phase = r.findings.find((f) => f.kind === "phase");
    expect(phase).toMatchObject({ phase: "endgame", best: "opening", severity: "high" });
    expect(kinds(r)).toEqual(expect.arrayContaining(["blunders", "misses", "conversion"]));
    expect(r.findings.find((f) => f.kind === "conversion")).toMatchObject({ lost: 8, total: 10 });
    // High-severity findings come first.
    expect(r.findings[0].severity).toBe("high");
});

test("older reports without the miss category fall back to missed tactics", () => {
    const games = Array.from({ length: 12 }, (_, i) => game(i));
    const r = weaknesses(
        games,
        scoresFor(games, () => ({ miss: null, missedTactics: 2 })),
    );
    expect(r.findings.find((f) => f.kind === "misses")).toMatchObject({ total: 24, perGame: 2 });
});

test("compares errors in time trouble with the rest of the game", () => {
    expect(lowClock("300+2")).toBe(30);
    expect(lowClock("60")).toBe(10);
    expect(lowClock("1/86400")).toBeNull();
    // 40 moves: clock drops below 30 s from move 35 on, where every other move is an error.
    const clocks = Array.from({ length: 40 }, (_, i) => (i < 33 ? 280 - i * 7 : 20 - i * 0.2));
    const games = Array.from({ length: 12 }, (_, i) => game(i, { clocks }));
    const r = weaknesses(
        games,
        scoresFor(games, () => ({ errors: [10, 35, 37, 39] })),
    );
    const clock = r.findings.find((f) => f.kind === "clock");
    expect(clock).toMatchObject({ kind: "clock" });
    expect(r.profile.lowRate).toBeGreaterThan(r.profile.otherRate! * 2);
});

test("flags a weaker color and opening families from results", () => {
    const games = Array.from({ length: 40 }, (_, i) =>
        game(i, {
            report_hash: null,
            opening: i % 2 ? "Sicilian Defense: Najdorf" : "Italian Game",
            result: i % 2 && i % 8 !== 1 ? "Lost" : "Won",
        }),
    );
    const r = weaknesses(games, new Map());
    expect(r.analyzed).toBe(0);
    expect(r.findings.find((f) => f.kind === "color")).toMatchObject({ weak: "black" });
    expect(r.findings.find((f) => f.kind === "opening")).toMatchObject({
        name: "Sicilian Defense",
        color: "black",
        games: 20,
    });
});

const error = (ply: number, kind: string, theme = "other", loss = 30): ErrorMove => ({
    ply,
    fen: "8/8/8/8/8/8/8/8 w - - 0 1",
    uci: "a1a2",
    san: "Ra2",
    best: "a1a8",
    bestSan: "Ra8",
    kind,
    theme,
    phase: "middlegame",
    winBefore: 60,
    winAfter: 60 - loss,
});

test("only serious, hurried errors right after a blunder count as tilt", () => {
    const games = Array.from({ length: 12 }, (_, i) => game(i));
    const r = weaknesses(
        games,
        scoresFor(games, () => ({
            mistakes: [
                error(20, "blunder", "hanging", 50),
                // Without clocks a later mistake is a plain mistake, a later blunder is tilt.
                error(24, "mistake", "hanging"),
                error(26, "blunder", "hanging"),
                // Too long after the blunder.
                error(40, "blunder", "missedFork"),
                { ...error(28, "blunder", "hanging"), winBefore: 5 },
            ],
        })),
    );
    const tilt = r.findings.find((f) => f.kind === "tilt");
    expect(tilt).toMatchObject({ count: 12, afterBlunder: 12, context: 0 });
    const hanging = r.findings.find((f) => f.kind === "theme" && f.theme === "hanging");
    expect(hanging).toMatchObject({ count: 36 });
    expect(hanging!.examples).toHaveLength(3);
    expect(new Set(hanging!.examples.map((e) => e.game)).size).toBe(3);
});

test("with clocks, a later error counts as tilt only when played much faster than usual", () => {
    // 300 s, ten seconds a move, then a 1 s move (move 12) and a 9 s move (move 13).
    const clocks = Array.from({ length: 11 }, (_, k) => 290 - k * 10);
    clocks.push(clocks[10] - 1, clocks[10] - 10, clocks[10] - 20);
    const g = game(0, { clocks });
    expect(rushedMove(g, 23)).toBe(true);
    expect(rushedMove(g, 25)).toBe(false);
    expect(rushedMove(game(0), 23)).toBeNull();
    const list = [error(21, "blunder"), error(23, "mistake"), error(25, "blunder")];
    expect(tiltReason(list[1], list, g, undefined)).toBe("afterBlunder");
    expect(tiltReason(list[2], list, g, undefined)).toBeNull();
    // Possible tilt or a quick restart still needs a hurried error; probable tilt counts all.
    expect(tiltReason(list[2], list, g, "possible")).toBeNull();
    expect(tiltReason(list[2], list, g, "flagged")).toBe("flagged");
});

test("games right after two quick losses or flagged by the tilt detector are a tilt context", () => {
    const g = (i: number, result: Game["result"], at: number) =>
        game(i, { result, at, elapsed: 300 });
    const lost1 = g(1, "Lost", 0),
        lost2 = g(2, "Lost", 400_000),
        quick = g(3, "Won", 400_000 + 300_000 + 60_000),
        later = g(4, "Won", 5_000_000),
        flagged = g(5, "Lost", 9_000_000);
    const context = tiltContext([lost1, lost2, quick, later, flagged], new Set([flagged]));
    expect(tiltContext([flagged], new Set([flagged]), new Set()).get(flagged)).toBe("possible");
    expect(context.get(quick)).toBe("streak");
    expect(context.get(later)).toBeUndefined();
    expect(context.get(lost2)).toBeUndefined();
    expect(context.get(flagged)).toBe("flagged");
});

test("splits by time control and compares with the previous window", () => {
    const games = Array.from({ length: 20 }, (_, i) =>
        game(i, { speed: i % 2 ? "blitz" : "rapid" }),
    );
    const speeds = bySpeed(
        games,
        scoresFor(games, (i) => ({ blunder: i % 2 })),
        new Map(),
    );
    expect(speeds.map((s) => [s.speed, s.profile.blundersPerGame])).toEqual(
        expect.arrayContaining([
            ["blitz", 1],
            ["rapid", 0],
        ]),
    );
    const now = weaknesses(
        games,
        scoresFor(games, () => ({ blunder: 0 })),
    ).profile;
    const before = weaknesses(
        games,
        scoresFor(games, () => ({ blunder: 2 })),
    ).profile;
    expect(trend(now, before, "blundersPerGame")).toEqual({ before: 2, direction: 1 });
    expect(trend(before, now, "blundersPerGame")?.direction).toBe(-1);
    expect(trend(now, now, "accuracy")?.direction).toBe(0);
    expect(trend(now, null, "accuracy")).toBeNull();
});

test("series trends compare the newest third with the oldest", () => {
    expect(seriesTrend([1, 1, 1, 1, 1])).toBeNull();
    expect(seriesTrend([2, 2, 1, 1, 0, 0], true)).toBe("improving");
    expect(seriesTrend([2, 2, 1, 1, 0, 0])).toBe("worsening");
    expect(seriesTrend([1, 1, 1, 1, 1, 1])).toBe("stable");
    expect(smooth([0, 4])).toEqual([0, 2]);
    expect(smooth(Array.from({ length: 50 }, (_, i) => i))).toHaveLength(16);
});

test("findings carry a per-game series for the sparkline", () => {
    const games = Array.from({ length: 20 }, (_, i) => game(i));
    const r = weaknesses(
        games,
        scoresFor(games, () => ({ blunder: 3, phases: [90, 60, 50] })),
    );
    expect(r.findings.length).toBeGreaterThan(0);
    for (const f of r.findings) expect(f.series?.length).toBeGreaterThan(0);
});
