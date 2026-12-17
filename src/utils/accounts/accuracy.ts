import type { StatsData } from "@/bindings";
import { reportIndex } from "@/utils/reports/archive";

type Accuracy = { white: number | null; black: number | null };

export async function reportAccuracies(games: StatsData[]) {
    const scores = new Map<string, Accuracy>();
    const index = await reportIndex();
    for (const game of games) {
        const hash = game.report_hash;
        if (!hash) continue;
        const score = index.get(hash);
        if (score && (score.white !== null || score.black !== null))
            scores.set(hash, { white: score.white, black: score.black });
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
