import { expect, test, vi } from "vitest";
import { averageAccuracy, reportAccuracies } from "@/utils/accounts/accuracy";
import type { StatsData } from "@/bindings";
vi.mock("@/utils/reports/archive", () => ({
    reportIndex: async () =>
        new Map([
            ["one", { white: 80, black: 60 }],
            ["two", { white: 0, black: 60 }],
        ]),
}));
test("accuracy is per reviewed game for the account's side and respects zero", async () => {
    const basic = {
        elapsed: null,
        clocks: [] as number[],
        opponent: "Opponent",
        date: "2026-01-01",
        time_control: "300",
        result: "Won",
        player_elo: 1200,
        opening: null,
        utc_time: null,
        opponent_elo: null,
    } as const;
    const games: StatsData[] = [
        { ...basic, is_player_white: true, report_hash: "one" },
        { ...basic, is_player_white: false, report_hash: "two" },
        { ...basic, is_player_white: true, report_hash: "missing" },
    ];
    const scores = await reportAccuracies(games);
    expect(scores.size).toBe(2);
    expect(averageAccuracy(games, scores)).toEqual({ count: 2, average: 70 });
    expect(
        averageAccuracy(
            games.filter((g) => g.is_player_white),
            scores,
        ),
    ).toEqual({ count: 1, average: 80 });
    expect(averageAccuracy([{ ...games[1], is_player_white: true }], scores)).toEqual({
        count: 1,
        average: 0,
    });
    expect(averageAccuracy([games[2]], scores)).toEqual({ count: 0, average: null });
});
