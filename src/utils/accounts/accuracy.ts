import { BaseDirectory, exists, readDir } from "@tauri-apps/plugin-fs";
import type { StatsData } from "@/bindings";
import { latestStockfishReportByHash } from "@/utils/reports/latest";

type Accuracy = { white: number | null; black: number | null };

// List once instead of probing every game on disk. Only retain the two scores.
export async function reportAccuracies(games: StatsData[]) {
    const scores = new Map<string, Accuracy>();
    const options = { baseDir: BaseDirectory.AppData };
    if (!(await exists("reports", options))) return scores;
    const hashes = new Set(games.map((g) => g.report_hash));
    const folders = (await readDir("reports", options)).filter(
        (d) => d.isDirectory && hashes.has(d.name),
    );
    for (let i = 0; i < folders.length; i += 4) {
        await Promise.all(
            folders.slice(i, i + 4).map(async ({ name }) => {
                const report = await latestStockfishReportByHash(name);
                if (!report || report.gameHash !== name) return;
                const side = (color: "white" | "black") => {
                    const score = report.summary[color].accuracy;
                    return Number.isFinite(score) &&
                        report.classified.some((m) => m.color === color && m.accuracy !== null)
                        ? score
                        : null;
                };
                scores.set(name, { white: side("white"), black: side("black") });
            }),
        );
    }
    return scores;
}

export function averageAccuracy(games: StatsData[], scores: Map<string, Accuracy>) {
    let sum = 0,
        count = 0;
    for (const game of games) {
        if (!game.report_hash) continue;
        const value = scores.get(game.report_hash)?.[game.is_player_white ? "white" : "black"];
        if (value == null) continue;
        sum += value;
        count++;
    }
    return { count, average: count ? sum / count : null };
}
