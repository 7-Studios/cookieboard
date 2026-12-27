import { expect, test } from "vitest";
import type { Accuracy } from "../accounts/accuracy";
import { profileSample } from "../accounts/profile";
import {
    countSpeeds,
    DEFAULT_SAMPLE,
    positionReliability,
    sampleReliability,
    selectProfileGames,
    splitSample,
} from "../accounts/sample";
import type { Game } from "../accounts/stats";

function game(day: number, speed = "blitz") {
    return {
        date: "2026.10.0" + day,
        at: day,
        speed,
        is_player_white: false,
        player_elo: 820,
        time_control: "180+2",
        clocks: [23, 18, 13, 12],
        result: "Won",
    } as Game;
}
const many = (n: number, speed: string, from = 0) =>
    Array.from({ length: n }, (_, i) => ({ ...game(1, speed), at: from + i }));

test.each([
    [500, 500, 120, 80],
    [80, 500, 80, 120],
    [500, 30, 170, 30],
    [200, 0, 200, 0],
    [0, 200, 0, 200],
    [60, 40, 60, 40],
])("%i rapid and %i blitz games make a sample of %i and %i", (r, b, rapid, blitz) => {
    expect(splitSample({ rapid: r, blitz: b }, DEFAULT_SAMPLE)).toEqual({ rapid, blitz });
    const games = [...many(r, "rapid"), ...many(b, "blitz", 1000)];
    expect(countSpeeds(selectProfileGames(games, DEFAULT_SAMPLE))).toEqual({ rapid, blitz });
});

test("bullet, daily games and unknown speeds never enter, not even to fill the sample", () => {
    const games = ["bullet", "ultrabullet", "daily", "correspondence", "classical", "unknown"].map(
        (speed, i) => game(i + 1, speed),
    );
    expect(selectProfileGames([...games, game(7)], DEFAULT_SAMPLE)).toEqual([game(7)]);
});

test("the newest games of each speed are used, back in the order they were played", () => {
    const games = [1, 2, 3, 4, 5, 6, 7, 8].map((d) => game(d, d % 2 ? "rapid" : "blitz"));
    const settings = { ...DEFAULT_SAMPLE, size: 50, rapidShare: 4 } as const;
    // 2 rapid games, and 48 places for blitz that rapid ones then fill.
    expect(selectProfileGames(games, settings)).toEqual(games);
    expect(
        splitSample({ rapid: 90, blitz: 90 }, { ...DEFAULT_SAMPLE, size: 50, rapidShare: 4 }),
    ).toEqual({ rapid: 2, blitz: 48 });
});

test("the cutoff date is included and applies before the limit", () => {
    const games = [game(1), game(2), game(3, "rapid"), game(4), game(5)];
    const settings = { ...DEFAULT_SAMPLE, mix: "blitz", until: "2026-10-04" } as const;
    expect(selectProfileGames(games, settings)).toEqual([games[0], games[1], games[3]]);
});

test("the full calendar year includes January 1 and more than 500 games", () => {
    const first = { ...game(1), date: "2026.01.01" };
    const last = { ...game(1), date: "2026.12.31" };
    const games = [
        { ...first, date: "2025.12.31" },
        first,
        ...Array.from({ length: 501 }, () => game(2)),
        last,
        { ...last, date: "2027.01.01" },
    ];
    const year = { ...DEFAULT_SAMPLE, size: "year" } as const;
    expect(selectProfileGames(games, year, 2026)).toHaveLength(503);
    expect(selectProfileGames(games, { ...year, until: "2026-01-01" }, 2026)).toEqual([first]);
});

test("sync duplicates count once but repeated openings on different dates are kept", () => {
    const first = { ...game(1), report_hash: "same", utc_time: "14:20:00" };
    const second = { ...first, ...game(2) };
    expect(selectProfileGames([first, { ...first }, second], DEFAULT_SAMPLE)).toEqual([
        first,
        second,
    ]);
});

test("confidence follows the number of games", () => {
    expect([10, 20, 60].map(sampleReliability)).toEqual(["low", "medium", "high"]);
    expect([4, 5, 20].map(positionReliability)).toEqual(["low", "medium", "high"]);
});

test("only the chosen player's classifications count, pressure uses the clock before moving", () => {
    const report = {
        patterns: { white: { classes: "9999" }, black: { classes: "2-78" } },
    } as Accuracy;
    expect(profileSample(game(1), "line", report)).toMatchObject({
        errors: [false, null, true, true],
        seconds: [null, 7, 7, 3],
        pressure: [false, false, true, true],
        white: false,
        rating: 820,
        result: "won",
        rapid: false,
    });
});

test("absent analysis and clocks stay unknown", () => {
    const sample = profileSample({ ...game(1), clocks: [], time_control: "-" }, "line");
    expect(sample.errors).toEqual([]);
    expect(sample.seconds).toEqual([]);
    expect(sample.pressure).toEqual([]);
});
