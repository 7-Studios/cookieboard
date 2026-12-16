import { expect, test, vi } from "vitest";
import { averageAccuracy, reportAccuracies } from "@/utils/accounts/accuracy";
import type { StatsData } from "@/bindings";
import { latestStockfishReportByHash } from "@/utils/reports/latest";

vi.mock("@tauri-apps/plugin-fs", () => ({
    BaseDirectory: { AppData: 0 },
    exists: async () => true,
    readDir: async () => ["one", "two", "other"].map((name) => ({ isDirectory: true, name })),
}));
vi.mock("@/utils/reports/latest", () => ({
    latestStockfishReportByHash: vi.fn<(gameHash: string) => Promise<unknown>>(
        async (gameHash: string) => ({
            gameHash,
            summary: { white: { accuracy: gameHash === "one" ? 80 : 0 }, black: { accuracy: 60 } },
            classified: [
                { color: "white", accuracy: 80 },
                { color: "black", accuracy: 60 },
            ],
        }),
    ),
}));
test("accuracy is per reviewed game for the account's side and respects zero", async () => {
    const basic = {
        date: "2026-01-01",
        time_control: "300",
        result: "Won",
        player_elo: 1200,
    } as const;
    const games: StatsData[] = [
        { ...basic, is_player_white: true, report_hash: "one" },
        { ...basic, is_player_white: false, report_hash: "two" },
        { ...basic, is_player_white: true, report_hash: "missing" },
    ];
    const scores = await reportAccuracies(games);
    expect(latestStockfishReportByHash).toHaveBeenCalledTimes(2);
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
