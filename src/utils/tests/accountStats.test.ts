import { expect, test } from "vitest";
import type { StatsData } from "@/bindings";
import {
    accountGames,
    activity,
    groups,
    performanceRating,
    ratingHistory,
    ratingForecast,
    record,
    recentGames,
} from "@/utils/accounts/stats";

const game: StatsData = {
    report_hash: null,
    elapsed: null,
    clocks: [],
    opponent: "Opponent",
    date: "2026-01-02",
    utc_time: "01:15:00",
    opening: "Scotch Game",
    player_elo: 1000,
    opponent_elo: 1100,
    is_player_white: true,
    time_control: "300+5",
    result: "Won",
};
const source = { site: "Chess.com", file: "a", player: "Player", games: [game] };

test("uses the site's speed rules and keeps rating pools separate", () => {
    const games = accountGames([
        source,
        { ...source, file: "b", site: "Lichess", games: [{ ...game, date: "2026-01-01" }] },
    ]);
    expect(games.map((g) => g.speed)).toEqual(["rapid", "blitz"]);
    expect(groups(games, (g) => g.file).map((g) => g.total)).toEqual([1, 1]);
});

test("opening conversion counts wins only, including draws in the denominator", () => {
    const games = accountGames([
        {
            ...source,
            games: [
                game,
                { ...game, result: "Drawn", opening: "Scotch Game: Lolli Variation" },
                { ...game, result: "Lost", opening: "French Defense" },
            ],
        },
    ]);
    expect(groups(games, (g) => g.opening!.split(":")[0])[0]).toMatchObject({
        name: "Scotch Game",
        won: 1,
        draw: 1,
        lost: 0,
        rate: 0.5,
    });
    expect(record(games)).toMatchObject({ total: 3, won: 1, draw: 1, lost: 1 });
    expect(record([]).rate).toBe(0);
});

test("performance uses opponent ratings, excludes missing ratings and avoids tiny samples", () => {
    const draws = Array.from({ length: 5 }, () => ({ ...game, result: "Drawn" as const }));
    expect(performanceRating(draws)).toBe(1100);
    expect(performanceRating([...draws.slice(1), { ...game, opponent_elo: null }])).toBeNull();
    expect(performanceRating(Array(5).fill(game))).toBeGreaterThan(1100);
});

test("recent slope uses the last 20 ratings in game order, even within one day", () => {
    const games = accountGames([
        {
            ...source,
            games: [
                { ...game, player_elo: 1900 },
                ...Array.from({ length: 20 }, (_, i) => ({ ...game, player_elo: 1000 + i * 2 })),
                { ...game, player_elo: 0 },
            ],
        },
    ]);
    expect(ratingHistory(games)).toMatchObject({
        last: 1038,
        peak: 1900,
        delta: -862,
        slope: 20,
        sample: 20,
    });
    expect(ratingHistory(games.slice(0, 4)).slope).toBeNull();
});

test("local hour, weekday and month follow the same clock and require five games to rank", () => {
    const games = accountGames([
        {
            ...source,
            games: [
                ...Array(5).fill(game),
                { ...game, utc_time: "04:15:00", result: "Lost" },
                { ...game, utc_time: null },
            ],
        },
    ]);
    const local = new Date("2026-01-02T01:15:00Z");
    const stats = activity(games);
    expect(stats.cells[(local.getDay() + 6) % 7][local.getHours()].won).toBe(5);
    expect(stats.ranked).toHaveLength(1);
    expect(stats.active.map((x) => x.total)).toEqual([5, 1]);
    expect(stats.months[0].total).toBe(7);
});

test("recent games use one limit across accounts, after filtering by color", () => {
    const games = accountGames([
        {
            ...source,
            games: [
                { ...game, utc_time: "04:00:00", is_player_white: false },
                { ...game, utc_time: "02:00:00" },
            ],
        },
        {
            ...source,
            file: "b",
            games: [
                { ...game, utc_time: "03:00:00" },
                { ...game, utc_time: "01:00:00" },
            ],
        },
    ]);
    expect(recentGames(games, "all", 2).map((g) => g.utc_time)).toEqual(["03:00:00", "04:00:00"]);
    expect(recentGames(games, "white", 2).map((g) => g.utc_time)).toEqual(["02:00:00", "03:00:00"]);
    expect(recentGames(games, "black", 500)).toHaveLength(1);
    expect(recentGames(games, "all", null)).toEqual(games);
    expect(recentGames(games, "all", 0)).toEqual([]);
});

test("forecasts from the last 50 observations, anchored at the latest rating", () => {
    const points = Array.from({ length: 50 }, (_, i) => ({ rating: 1000 + 2 * i }));
    expect(ratingForecast(points.slice(1))).toBeNull();
    const forecast = ratingForecast([{ rating: 9999 }, ...points]);
    expect(forecast?.map((p) => p.rating)).toEqual([1118, 1138, 1158]);
    expect(forecast?.[2]).toMatchObject({ low: 1158, high: 1158, change: 60 });
    expect(ratingForecast(points.reverse())?.[2].change).toBe(-60);
});
test("volatile ratings produce a wider range further out", () => {
    const band = ratingForecast(
        Array.from({ length: 50 }, (_, i) => ({ rating: 1500 + (i % 2) * 10 })),
    )!;
    expect(band[2].high - band[2].low).toBeGreaterThan(band[0].high - band[0].low);
});

test("the forecast uses the interior ratings even with identical endpoints", () => {
    const path = Array.from({ length: 50 }, (_, i) => ({
        rating: i === 0 || i === 49 ? 1200 : i < 25 ? 1180 : 1220,
    }));
    expect(ratingForecast(path)?.[2].change).toBeGreaterThan(0);
    expect(ratingForecast(path.reverse())?.[2].change).toBeLessThan(0);
});
