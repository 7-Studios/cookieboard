import { BaseDirectory, exists, readDir, readTextFile } from "@tauri-apps/plugin-fs";
import useSWR from "swr";
import type { ClassificationCounts } from "@/utils/classification/types";
import { averageLoss, estimateGameRating } from "@/utils/classification/gameRating";
import { getMainLine, parsePGN } from "@/utils/chess";
import { type GameReport, gameHash, parseReport, reportDirectory } from "./format";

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
    const dir = reportDirectory(hash);
    const options = { baseDir: BaseDirectory.AppData };
    if (!(await exists(dir, options))) return null;
    let latest: GameReport | null = null;
    for (const entry of await readDir(dir, options)) {
        if (!entry.isFile || !entry.name.endsWith(".json")) continue;
        try {
            const report = parseReport(await readTextFile(`${dir}/${entry.name}`, options));
            if (isStockfish(report) && (!latest || report.createdAt > latest.createdAt)) {
                latest = report;
            }
        } catch {
            // Not a report, or another format version.
        }
    }
    return latest;
}

/**
 * Accuracy, Game Rating and move counts of both players from the game's newest Stockfish
 * report; undefined while loading, null without one.
 */
export function useGameReportStats(game: {
    moves: string;
    fen: string;
    white_elo?: number | null;
    black_elo?: number | null;
}): Record<Side, SideStats> | null | undefined {
    const { data } = useSWR(
        ["game-report-stats", game.fen, game.moves, game.white_elo, game.black_elo],
        async () => {
            const report = await latestStockfishReport(game.moves, game.fen);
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
        },
        { revalidateOnFocus: false },
    );
    return data;
}
