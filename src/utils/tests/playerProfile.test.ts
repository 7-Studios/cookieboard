import { expect, test } from "vitest";
import type { Accuracy } from "../accounts/accuracy";
import { profileSample, selectProfileGames } from "../accounts/profile";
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
    } as Game;
}

test("historical profiles apply the inclusive cutoff and speed before the limit", () => {
    const games = [game(1), game(2), game(3, "rapid"), game(4), game(5)];
    expect(selectProfileGames(games, "blitz", "2026-10-04", 2)).toEqual([games[1], games[3]]);
    expect(selectProfileGames(games, "all", "", 3)).toEqual(games.slice(-3));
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
    });
});

test("absent analysis and clocks stay unknown", () => {
    const sample = profileSample({ ...game(1), clocks: [], time_control: "-" }, "line");
    expect(sample.errors).toEqual([]);
    expect(sample.seconds).toEqual([]);
    expect(sample.pressure).toEqual([]);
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
    expect(selectProfileGames(games, "all", "", "year", 2026)).toHaveLength(503);
    expect(selectProfileGames(games, "all", "2026-01-01", "year", 2026)).toEqual([first]);
});

test("sync duplicates count once but repeated openings on different dates are kept", () => {
    const first = { ...game(1), report_hash: "same", utc_time: "14:20:00" };
    const second = { ...first, ...game(2) };
    expect(selectProfileGames([first, { ...first }, second], "blitz", "", "year", 2026)).toEqual([
        first,
        second,
    ]);
});
