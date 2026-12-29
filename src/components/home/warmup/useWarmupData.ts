import { useMemo, useState } from "react";
import useSWRImmutable from "swr/immutable";
import { reportAccuracies } from "@/utils/accounts/accuracy";
import { accountGames, type Game } from "@/utils/accounts/stats";
import { useAccountGames } from "@/utils/accounts/useAccountGames";
import {
    openingLines,
    openingOrder,
    WARMUP_GAMES,
    warmupPositions,
    weakestMoves,
} from "@/utils/accounts/warmup";
import type { GameReport } from "@/utils/reports/format";
import { latestStockfishReportByHash } from "@/utils/reports/latest";

/** Report files read at the same time. */
const READERS = 4;

async function load(games: Game[], onProgress: (share: number) => void) {
    const scores = await reportAccuracies(games);
    const analysed = games
        .filter((g) => g.report_hash && scores.has(g.report_hash))
        .slice(-WARMUP_GAMES);
    const reports: { report: GameReport; game: Game }[] = [];
    let next = analysed.length - 1;
    let done = 0;
    const read = async () => {
        while (next >= 0) {
            const game = analysed[next--];
            // A report may be gone or unreadable: the others are enough.
            const report = await latestStockfishReportByHash(game.report_hash!).catch(() => null);
            if (report) reports.push({ report, game });
            onProgress(++done / analysed.length);
        }
    };
    await Promise.all(Array.from({ length: READERS }, read));
    // Repeated downloads of a game share its report.
    const unique = [...new Map(reports.map((r) => [r.report.gameHash, r])).values()];
    return {
        games: unique.length,
        pool: unique.flatMap(({ report, game }) => warmupPositions(report, game)),
        openings: openingOrder(openingLines(unique, "white"), openingLines(unique, "black")),
        weakest: weakestMoves(unique),
    };
}
export type WarmupData = Awaited<ReturnType<typeof load>>;

/** The player's positions and openings, from the saved reports of their newest games. */
export function useWarmupData() {
    const { data: sources, isLoading, error } = useAccountGames();
    const games = useMemo(() => accountGames(sources ?? []), [sources]);
    const [progress, setProgress] = useState(0);
    // The session on screen keeps its positions while other games are analysed.
    const { data, error: loadError } = useSWRImmutable(
        sources ? ["warmup", games.length, games.at(-1)?.at] : null,
        () => load(games, setProgress),
        { revalidateOnMount: true },
    );
    return {
        data,
        progress,
        isLoading: isLoading || (!!sources && !data),
        error: error ?? loadError,
    };
}
