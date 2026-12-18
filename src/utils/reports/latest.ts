import { readReport, reportFiles } from "./files";
import { storedStats } from "./archive";
import useSWR from "swr";
import type { ClassificationCounts } from "@/utils/classification/types";
import { averageLoss, estimateGameRating } from "@/utils/classification/gameRating";
import { getMainLine, parsePGN } from "@/utils/chess";
import { type GameReport, gameHash } from "./format";

type Side = "white" | "black";

export interface SideStats {
    accuracy: number;
    gameRating: number | null;
    /** Moves per category, from the report as reclassified on load. */
    counts: ClassificationCounts;
}

/** Game Rating of each side from a report (average loss per move, see gameRating). */
export function reportGameRatings(
    report: GameReport,
    elo: { white?: number | null; black?: number | null },
): Record<Side, number | null> {
    const rating = (color: Side) => {
        const moves = report.classified.filter((m) => m.color === color);
        const meanLoss = averageLoss(moves.map((m) => m.loss));
        if (meanLoss === null) return null;
        return estimateGameRating({
            meanLoss,
            moves: moves.filter((m) => m.loss !== null).length,
            rating: elo[color],
        });
    };
    return { white: rating("white"), black: rating("black") };
}

const isStockfish = (report: GameReport) => /stockfish/i.test(report.engine.name);

/** The newest saved Stockfish report of a game, or null when there is none. */
export async function latestStockfishReport(pgn: string, fen: string): Promise<GameReport | null> {
    const tree = await parsePGN(pgn, fen);
    return latestStockfishReportByHash(await gameHash(tree.root.fen, getMainLine(tree.root)));
}

/** The newest saved Stockfish report under one game hash, or null. */
export async function latestStockfishReportByHash(hash: string): Promise<GameReport | null> {
    let latest: GameReport | null = null;
    for (const path of await reportFiles(hash)) {
        try {
            const report = await readReport(path);
            if (isStockfish(report) && (!latest || report.createdAt > latest.createdAt)) {
                latest = report;
            }
        } catch {
            // Not a report, or another format version.
        }
    }
    return latest;
}

type StatsGame = {
    moves: string;
    fen: string;
    white_elo?: number | null;
    black_elo?: number | null;
};

/**
 * Accuracy, Game Rating and move counts of both players from the game's newest
 * Stockfish report, or null without one.
 */
export async function gameReportStats(game: StatsGame): Promise<Record<Side, SideStats> | null> {
    const tree = await parsePGN(game.moves, game.fen);
    const hash = await gameHash(tree.root.fen, getMainLine(tree.root));
    const summary = await storedStats(hash, game);
    if (summary) return summary;
    const report = await latestStockfishReportByHash(hash);
    if (!report) return null;
    const ratings = reportGameRatings(report, {
        white: game.white_elo,
        black: game.black_elo,
    });
    return {
        white: {
            accuracy: report.summary.white.accuracy,
            gameRating: ratings.white,
            counts: report.summary.white.counts,
        },
        black: {
            accuracy: report.summary.black.accuracy,
            gameRating: ratings.black,
            counts: report.summary.black.counts,
        },
    };
}

/** SWR key of a game's report stats (shared by the cards and the viewer's sorting). */
export const gameReportStatsKey = (game: StatsGame) =>
    ["game-report-stats", game.fen, game.moves, game.white_elo, game.black_elo] as const;

/** {@link gameReportStats} as a hook: undefined while loading. */
export function useGameReportStats(game: StatsGame): Record<Side, SideStats> | null | undefined {
    const { data } = useSWR(gameReportStatsKey(game), () => gameReportStats(game), {
        revalidateOnFocus: false,
    });
    return data;
}
