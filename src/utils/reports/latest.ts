import { BaseDirectory, exists, readDir, readTextFile } from "@tauri-apps/plugin-fs";
import useSWR from "swr";
import { averageLoss, estimateGameRating } from "@/utils/classification/gameRating";
import { informativeLossBins, likelihoodGameRating } from "@/utils/classification/gameRatingModel";
import { ratingPool } from "@/utils/classification/ratingScales";
import { getMainLine, parsePGN } from "@/utils/chess";
import { type GameReport, gameHash, parseReport, reportDirectory } from "./format";

type Side = "white" | "black";

/** A Game Rating with its uncertainty (sd null for the fallback model). */
export interface GameRatingValue {
    rating: number;
    sd: number | null;
    /** Informative moves behind a likelihood estimate. */
    moves: number | null;
}

export interface SideStats {
    accuracy: number;
    gameRating: GameRatingValue | null;
}

/**
 * Game Rating of each side from a report: the likelihood model (gameRatingModel)
 * when the side has enough informative moves, else the average-loss model
 * (gameRating) as a fallback.
 */
export function reportGameRatings(
    report: GameReport,
    elo: { white?: number | null; black?: number | null },
    game: { site?: string | null; timeControl?: string | null } = {},
): Record<Side, GameRatingValue | null> {
    const pool = ratingPool(game.site, game.timeControl);
    const rating = (color: Side): GameRatingValue | null => {
        const bins = informativeLossBins(report.classified, report.analysis, color);
        const likely = likelihoodGameRating(bins, elo[color], pool);
        if (likely) return { rating: likely.rating, sd: likely.sd, moves: likely.moves };
        const moves = report.classified.filter((m) => m.color === color);
        const meanLoss = averageLoss(moves.map((m) => m.loss));
        if (meanLoss === null) return null;
        const fallback = estimateGameRating({
            meanLoss,
            moves: moves.filter((m) => m.loss !== null).length,
            rating: elo[color],
        });
        return fallback === null ? null : { rating: fallback, sd: null, moves: null };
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
 * Accuracy and Game Rating of both players from the game's newest Stockfish
 * report; undefined while loading, null without one.
 */
export function useGameReportStats(game: {
    moves: string;
    fen: string;
    white_elo?: number | null;
    black_elo?: number | null;
    site?: string | null;
    time_control?: string | null;
}): Record<Side, SideStats> | null | undefined {
    const { data } = useSWR(
        [
            "game-report-stats",
            game.fen,
            game.moves,
            game.white_elo,
            game.black_elo,
            game.site,
            game.time_control,
        ],
        async () => {
            const report = await latestStockfishReport(game.moves, game.fen);
            if (!report) return null;
            const ratings = reportGameRatings(
                report,
                { white: game.white_elo, black: game.black_elo },
                { site: game.site, timeControl: game.time_control },
            );
            return {
                white: { accuracy: report.summary.white.accuracy, gameRating: ratings.white },
                black: { accuracy: report.summary.black.accuracy, gameRating: ratings.black },
            };
        },
        { revalidateOnFocus: false },
    );
    return data;
}
