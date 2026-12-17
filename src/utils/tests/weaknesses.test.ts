import { expect, test } from "vitest";
import type { Game } from "@/utils/accounts/stats";
import type { Accuracy } from "@/utils/accounts/accuracy";
import { lowClock, weaknesses } from "@/utils/accounts/weaknesses";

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
    };
    const [opening, middlegame, endgame] = s.phases ?? [84, 82, 81];
    const both = (v: number | null) => ({ white: v, black: v });
    return {
        white: 80,
        black: 80,
        patterns: {
            white: pattern,
            black: pattern,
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
