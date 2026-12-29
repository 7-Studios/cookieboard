import { expect, test, vi } from "vitest";
import { commands, type BestMoves } from "@/bindings";
import { checkAnswer } from "@/components/home/warmup/checkAnswer";
import { afterBest } from "@/utils/accounts/practiceLines";
import type { LocalEngine } from "@/utils/engines";
import type { ClassifiedMove } from "@/utils/classification/types";
import {
    comparableWarmups,
    DURATIONS,
    STAGES,
    STAGE_SECONDS,
    warmupPlan,
    firstPace,
    type Level,
    nextPace,
    nextPosition,
    offDay,
    openingLines,
    quickAnswer,
    gradeLoss,
    reference,
    remember,
    type Seen,
    usualShare,
    warmedUpToday,
    type WarmupPosition,
    type WarmupResult,
} from "@/utils/accounts/warmup";
import { daysLeft } from "@/utils/accounts/practice";

test("all nonempty stage combinations allocate exactly the selected duration", () => {
    expect(warmupPlan(10, [...STAGES]).seconds).toEqual(STAGE_SECONDS);
    expect(() => warmupPlan(3, [])).toThrow("Select at least one warm-up stage");
    for (const minutes of DURATIONS) {
        for (let mask = 1; mask < 16; mask++) {
            const selected = STAGES.filter((_, i) => mask & (1 << i));
            const { seconds } = warmupPlan(minutes, selected);
            expect(Object.values(seconds).reduce((sum, n) => sum + n, 0)).toBe(minutes * 60);
            expect(STAGES.filter((stage) => seconds[stage] > 0)).toEqual(selected);
        }
    }
});

const DAY = 86_400_000;
const NOW = 100 * DAY;
const fen = "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1";
const position = (key: string, over: Partial<WarmupPosition> = {}): WarmupPosition => ({
    key,
    level: "wake",
    kind: "free",
    fen,
    color: "white",
    best: "a2a3",
    bestSan: "a3",
    line: [],
    alternatives: [],
    last: null,
    mate: null,
    played: { uci: "h2h3", san: "h3" } as ClassifiedMove,
    puzzle: null,
    ...over,
});
const first = (pool: WarmupPosition[], seen: Seen = {}, used: WarmupPosition[] = []) =>
    nextPosition(pool, "wake", firstPace("wake"), seen, used, NOW, () => 0.9);

test("new positions come before any other, and right answers rest", () => {
    const [a, b] = [position("a:wake"), position("b:wake")];
    const right = remember({}, a.key, true, NOW - DAY);
    expect(first([a, b], right)).toBe(b);
    // Nothing else is left: an answered one is better than an empty level.
    expect(first([a, b], right, [b])).toBe(a);
    expect(first([a, b], right, [a, b])).toBeNull();
    // A wrong answer may come back at once, after the new ones.
    const both = remember(right, b.key, false, NOW - 1);
    expect(first([a, b], both)).toBe(b);
});

test("two exercises from the same move never come in one session", () => {
    const missed = position("a:see", { level: "see", kind: "fork" });
    const same = position("a:decide", { level: "decide", kind: "single" });
    const pace = firstPace("decide");
    expect(nextPosition([missed, same], "decide", pace, {}, [missed], NOW)).toBeNull();
});

test("three right answers bring harder positions, two wrong ones easier", () => {
    const play = (level: Level, answers: boolean[]) =>
        answers.reduce((pace, right) => nextPace(level, pace, right), firstPace(level)).rung;
    expect(play("see", [true, true])).toBe(2);
    expect(play("see", [true, true, true])).toBe(3);
    expect(play("see", [true, false, true, false])).toBe(2);
    expect(play("see", [false, false])).toBe(1);
    expect(play("wake", [false, false, false, false])).toBe(0);
    expect(play("wake", Array(9).fill(true))).toBe(1);
});

test("an answer is known without the engine whenever the report settles it", () => {
    const decide = position("a:decide", {
        level: "decide",
        kind: "several",
        alternatives: [
            { uci: "b2b3", verdict: "excellent" },
            { uci: "h2h3", verdict: "wrong" },
        ],
    });
    expect(quickAnswer(decide, "a2a3", "a3")).toBe("best");
    expect(quickAnswer(decide, "b2b3", "b3")).toBe("excellent");
    expect(quickAnswer(decide, "h2h3", "h3")).toBe("wrong");
    expect(quickAnswer(decide, "c2c3", "c3")).toBeNull();
    expect(
        quickAnswer(position("single", { level: "decide", kind: "single" }), "c2c3", "c3"),
    ).toBeNull();
    expect(quickAnswer(position("a:wake"), "c2c3", "c3")).toBeNull();
    expect(quickAnswer(position("a:wake", { mate: 1 }), "c2c3", "c3#")).toBe("best");
    expect(quickAnswer(position("a:see", { mate: 2 }), "c2c3", "c3")).toBeNull();
    // Castling is the same move however it is written.
    const castle = position("a:wake", { best: "e1h1" });
    expect(quickAnswer(castle, "e1g1", "O-O")).toBe("best");
    expect(quickAnswer(castle, "e1c1", "O-O-O")).toBeNull();
});

test("excellent alternatives count across all report lines, for either color", () => {
    const pv = (uci: string, value: number, type = "cp") =>
        ({ uciMoves: [uci], sanMoves: [uci], score: { value: { type, value } } }) as BestMoves;
    for (const color of ["white", "black"] as const) {
        const sign = color === "white" ? 1 : -1;
        const ref = reference(
            [pv("a2a3", 0), pv("b2b3", -10 * sign), pv("c2c3", -18 * sign), pv("d2d3", -40 * sign)],
            color,
        );
        const p = position("a", { ...ref, color, level: "see" });
        expect(quickAnswer(p, "c2c3", "c3")).toBe("excellent");
        expect(quickAnswer(p, "d2d3", "d3")).toBe("wrong");
        expect(quickAnswer({ ...p, level: "decide" }, "d2d3", "d3")).toBe("good");
        const mate = position("m", {
            ...reference(
                [
                    pv("a2a3", 2 * sign, "mate"),
                    pv("b2b3", 2 * sign, "mate"),
                    pv("c2c3", 3 * sign, "mate"),
                ],
                color,
            ),
            color,
        });
        expect(quickAnswer(mate, "b2b3", "b3")).toBe("excellent");
        expect(quickAnswer(mate, "c2c3", "c3")).toBe("wrong");
        expect(quickAnswer({ ...mate, mate: 1 }, "b2b3", "b3")).toBe("wrong");
    }
    expect(gradeLoss(2, false)).toBe("wrong");
    expect(gradeLoss(5, true)).toBe("wrong");
});

test("the engine checks unlisted moves even for a supposedly unique tactic", async () => {
    const p = position("a", { level: "see", kind: "fork" });
    const engine = { path: "test" } as LocalEngine;
    const step = afterBest(p.fen, "c2c3")!;
    const search = vi.spyOn(commands, "analyzeGame");
    const scores = (after: number) =>
        ({
            status: "ok",
            data: [20, after].map((value) => ({
                best: [{ score: { value: { type: "cp", value } } }],
            })),
        }) as Awaited<ReturnType<typeof commands.analyzeGame>>;
    try {
        search
            .mockResolvedValueOnce(scores(6))
            .mockResolvedValueOnce(scores(-150))
            .mockRejectedValueOnce(new Error("offline"));
        expect(await checkAnswer(engine, p, step)).toBe("excellent");
        expect(await checkAnswer(engine, p, step)).toBe("wrong");
        expect(await checkAnswer(engine, p, step)).toBe("unverified");
        expect(await checkAnswer(engine, { ...p, mate: 1 }, step)).toBe("wrong");
        expect(search).toHaveBeenCalledTimes(3);
    } finally {
        search.mockRestore();
    }
});

const result = (right: number, at = NOW): WarmupResult => ({
    at,
    scores: {
        wake: { right, total: 10 },
        see: { right, total: 8 },
        decide: { right, total: 10 },
        opening: { right: 0, total: 0 },
    },
});

test("a warm-up is only compared after five others, and only a clear drop counts", () => {
    const usual = Array.from({ length: 5 }, () => result(7));
    const old = result(5);
    const short = { ...old, minutes: 3 as const };
    const partial = { ...old, scores: { ...old.scores, wake: { right: 0, total: 0 } } };
    expect(comparableWarmups({ ...old, minutes: 10 }, [old, short, partial])).toEqual([old]);
    expect(comparableWarmups(short, [old, short, partial])).toEqual([short]);
    expect(usualShare(usual.slice(1), "wake")).toBeNull();
    expect(usualShare(usual, "wake")).toBe(0.7);
    expect(usualShare(usual, "opening")).toBeNull();
    expect(offDay(result(1), usual.slice(1))).toBe(false);
    expect(offDay(result(6), usual)).toBe(false);
    expect(offDay(result(3), usual)).toBe(true);
});

test("the warm-up counts for the day it ended", () => {
    const noon = new Date(2026, 11, 29, 12).getTime();
    expect(warmedUpToday([], noon)).toBe(false);
    expect(warmedUpToday([result(5, noon - 3_600_000)], noon)).toBe(true);
    expect(warmedUpToday([result(5, noon - DAY)], noon)).toBe(false);
});

test("a position missed in the warm-up is due in Puzzles at once", () => {
    expect(daysLeft({ hits: 0, last: NOW }, NOW)).toBe(0);
});

test("the openings follow the usual moves and accept the player's other sound ones", () => {
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const game = (moves: string[], losses: Record<number, number> = {}) =>
        ({
            game: { is_player_white: true, opening: "Scotch Game: Main Line" },
            report: {
                initialFen: start,
                moves,
                classified: moves.map((uci, i) => ({ uci, loss: losses[i] ?? 0 })),
            },
        }) as unknown as Parameters<typeof openingLines>[0][number];
    const scotch = ["e2e4", "e7e5", "g1f3", "b8c6", "d2d4", "e5d4", "f3d4"];
    const games = [
        ...Array.from({ length: 3 }, () => game(scotch)),
        game([...scotch.slice(0, 4), "f1c4"]),
        // An error is not part of the repertoire.
        game([...scotch.slice(0, 4), "f3g5"], { 4: 30 }),
        game(["e2e4", "c7c5", "g1f3"]),
        game(["e2e4", "c7c5", "g1f3"]),
    ];
    const [main, second] = openingLines(games, "white");
    expect(main.name).toBe("Scotch Game");
    expect(main.moves.map((m) => m.uci)).toEqual(scotch);
    expect(main.moves[4].good).toEqual(["d2d4", "f1c4"]);
    expect(second.moves.map((m) => m.uci)).toEqual(["e2e4", "c7c5", "g1f3"]);
    expect(openingLines(games, "black")).toEqual([]);
});
