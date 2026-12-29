import { expect, test } from "vitest";
import type { Game } from "@/utils/accounts/stats";
import type { Accuracy } from "@/utils/accounts/accuracy";
import { detectTilt, flagged, pace, tiltKey } from "@/utils/accounts/tilt";

const clocks = (seconds: number) => Array.from({ length: 20 }, (_, i) => 300 - i * seconds);
const game = (i: number): Game => ({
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
    opponent_elo: null,
    opening: null,
    is_player_white: true,
    result: "Lost",
    at: i * 600000,
    elapsed: 240,
    clocks: clocks(5),
});
function score(accuracy: number, errors: number[] = []): Accuracy {
    const pattern = {
        moves: 20,
        errors,
        meanLoss: 3,
        averageCpLoss: 60,
        counts: { blunder: errors.length, mistake: 0, miss: null, inaccuracy: null },
        final_win: null,
        missedTactics: null,
        hadWinningPosition: null,
        hadLosingPosition: null,
        mistakes: null,
        classes: null,
    };
    return {
        white: accuracy,
        black: 72,
        patterns: { white: pattern, black: pattern, phases: null, classifier: 2 },
    };
}
const games = Array.from({ length: 51 }, (_, i) => game(i));
function last(current: Game, accuracy: Accuracy) {
    const scores = new Map(games.map((g) => [g.report_hash!, score(80)]));
    scores.set(current.report_hash!, accuracy);
    return detectTilt([...games, current], scores).at(-1)!;
}
test("one poor game or losses alone are insufficient, and unrelated pools stay separate", () => {
    expect(last(game(52), score(41)).level).toBe("below");
    expect(last(game(52), score(80)).level).toBe("normal");
    expect(last({ ...game(52), speed: "rapid" }, score(41)).level).toBe("unknown");
    expect(last({ ...game(52), file: "other" }, score(41)).level).toBe("unknown");
    expect(last(game(52), score(80)).sample).toBe(50);
});
test("a rapid error burst with ample time can be flagged and corrected", () => {
    const row = last({ ...game(52), clocks: clocks(1) }, score(42, [8, 9, 10]));
    expect(row.level).toBe("very");
    expect(row.signals).toEqual(expect.arrayContaining(["rush", "fast", "streak"]));
    expect(flagged(row, {})).toBe(true);
    expect(flagged(row, { [row.key]: false })).toBe(false);
    expect(tiltKey({ ...row.game, utc_time: "12:45:00" })).not.toBe(row.key);
    expect(flagged(last(game(52), score(80)), { [row.key]: true })).toBe(true);
});
test("accounts for increments, missing clocks and time trouble", () => {
    expect(pace({ ...game(2), time_control: "300+2", clocks: clocks(1) }, [8])?.seconds).toBe(3);
    expect(pace({ ...game(2), clocks: clocks(1).map((t) => t - 270) }, [8])).toBeNull();
    expect(last({ ...game(52), clocks: [] }, score(42, [8, 9, 10])).level).toBe("possible");
    expect(last({ ...game(52), clocks: [] }, score(42, [8, 12, 17])).level).toBe("below");
});
test("reports an estimated quick restart only with a finish estimate", () => {
    const g = { ...game(52), at: game(50).at + 250000 };
    expect(last(g, score(51, [7, 8])).signals).toContain("restart");
    // One behaviour signal on a severe drop is probable, not very probable.
    expect(last(g, score(51, [7, 8])).level).toBe("likely");
    expect(last({ ...g, utc_time: null }, score(51, [7, 8])).signals).not.toContain("restart");
});
