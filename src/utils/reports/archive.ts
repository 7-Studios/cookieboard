import { mutate } from "swr";
import { commands, type ReportScore } from "@/bindings";
import { positionFromFen } from "@/utils/chessops";
import { averageCentipawnLoss } from "@/utils/classification/acpl";
import { averageLoss, estimateGameRating } from "@/utils/classification/gameRating";
import { phaseAccuracy, phaseOfPly } from "@/utils/classification/phases";
import { CLASSIFICATIONS } from "@/utils/classification/types";
import { getGamePhases } from "@/utils/phase";
import { type GameReport, reportDirectory } from "./format";
import { automaticId, readReport } from "./files";
import { missedTactic, tacticAfter } from "./tactics";
import { errorTheme } from "./themes";

/** Raise when the categories or the accuracy change: older summaries are then rebuilt. */
const CLASSIFIER_VERSION = 2;

export function checked<T>(result: { status: "ok"; data: T } | { status: "error"; error: string }) {
    if (result.status === "error") throw new Error(result.error);
    return result.data;
}

export function summarize(report: GameReport) {
    const boards = report.classified
        .map((m) => positionFromFen(m.fenBefore)[0])
        .filter((b) => b != null);
    const { middlegamePly, endgamePly } = getGamePhases(boards);
    const acpl = averageCentipawnLoss(
        report.analysis.map((a) => a.best[0]?.score.value),
        report.classified.map((m) => m.color),
    );
    const side = (color: "white" | "black") => {
        const own = report.classified.filter((m) => m.color === color);
        const moves = own.filter((m) => m.loss !== null);
        const meanLoss = averageLoss(moves.map((m) => m.loss));
        const last = report.classified.at(-1);
        const { accuracy, counts } = report.summary[color];
        return {
            accuracy:
                moves.some((m) => m.accuracy !== null) && Number.isFinite(accuracy)
                    ? accuracy
                    : null,
            counts,
            meanLoss,
            moves: moves.length,
            final_win:
                last?.winAfter == null
                    ? null
                    : last.color === color
                      ? last.winAfter
                      : 100 - last.winAfter,
            errors: moves
                .filter((m) => m.classification === "mistake" || m.classification === "blunder")
                .map((m) => Math.ceil(m.ply / 2)),
            averageCpLoss: acpl[color],
            playedTactics: moves.filter(
                (m) => m.bestUci === m.uci && tacticAfter(m.fenBefore, m.uci),
            ).length,
            missedTactics: moves.filter((m) => missedTactic(m)).length,
            // Combined with the actual result of each game, these flag conversion and recovery opportunities.
            hadWinningPosition: moves.some((m) => (m.winBefore ?? 0) >= 90),
            hadLosingPosition: moves.some((m) => (m.winBefore ?? 100) <= 10),
            // Every serious error, with enough to show it again and to train on it.
            mistakes: moves
                .filter(
                    (m) =>
                        m.classification === "mistake" ||
                        m.classification === "blunder" ||
                        m.classification === "miss",
                )
                .map((m) => ({
                    ply: m.ply,
                    fen: m.fenBefore,
                    uci: m.uci,
                    san: m.san,
                    best: m.bestUci,
                    bestSan: m.bestSan,
                    kind: m.classification!,
                    theme: errorTheme(
                        m,
                        report.analysis[m.ply - 1]?.best[0],
                        report.analysis[m.ply]?.best[0],
                    ),
                    phase: phaseOfPly(m.ply, middlegamePly, endgamePly),
                    winBefore: m.winBefore,
                    winAfter: m.winAfter,
                })),
            // Every own move's category, to match with the clock (time spent per category).
            classes: own
                .map((m) => {
                    const i = m.classification ? CLASSIFICATIONS.indexOf(m.classification) : -1;
                    return i < 0 ? "-" : String(i);
                })
                .join(""),
        };
    };
    return {
        classifier: CLASSIFIER_VERSION,
        engine: report.engine.name,
        version: report.engine.version,
        mode: report.goMode,
        options: report.options,
        phases: phaseAccuracy(report.classified, middlegamePly, endgamePly),
        white: side("white"),
        black: side("black"),
    };
}

export async function indexReport(report: GameReport) {
    if (!/stockfish/i.test(report.engine.name)) return;
    const details = summarize(report);
    const score: ReportScore = {
        hash: report.gameHash,
        id: report.id,
        created: report.createdAt,
        white: details.white.accuracy,
        black: details.black.accuracy,
    };
    checked(await commands.storeSummary(score, JSON.stringify(details)));
    return score;
}

export async function storedStats(
    hash: string,
    game: { white_elo?: number | null; black_elo?: number | null },
) {
    const text = checked(await commands.reportDetails(hash));
    if (!text) return null;
    const details = JSON.parse(text) as ReturnType<typeof summarize>;
    const side = (color: "white" | "black") => {
        const { counts, accuracy, meanLoss, moves } = details[color];
        const rating = color === "white" ? game.white_elo : game.black_elo;
        return {
            counts,
            accuracy: accuracy ?? 0,
            gameRating: meanLoss === null ? null : estimateGameRating({ meanLoss, moves, rating }),
        };
    };
    return { white: side("white"), black: side("black") };
}

// Import legacy files once, without rewriting them. A failed import can be retried.
let importing: Promise<void> | undefined;
async function backfill() {
    const [rows, files] = await Promise.all([commands.reportIndex(), commands.reportInventory()]);
    const known = new Map(
        checked(rows).map(({ score, patterns }) => [
            score.hash,
            {
                ...score,
                complete: patterns?.white.errors != null,
                detailed:
                    patterns?.white.classes != null &&
                    (patterns.classifier ?? 1) >= CLASSIFIER_VERSION,
            },
        ]),
    );
    const index = async (hash: string, name: string, id: string) => {
        try {
            const report = await readReport(reportDirectory(hash) + "/" + name);
            if (report.gameHash !== hash || report.id !== id) return;
            await indexReport(report);
        } catch (error) {
            console.warn("Could not index report", name, error);
        }
    };
    // Summaries from before the error list are read again first. The ones without the move
    // categories, or by older classification rules, are complete enough for the stats:
    // they are upgraded in the background, without delaying the first load.
    const later: [string, string, string][] = [];
    for (const { hash, name } of checked(files)) {
        const current = known.get(hash);
        const id = name.replace(/\.json(\.gz)?$/, "");
        if (current?.id === id ? current.complete : current && id === automaticId) {
            if (current?.id === id && !current.detailed) later.push([hash, name, id]);
            continue;
        }
        await index(hash, name, id);
    }
    if (later.length)
        void (async () => {
            for (const [i, item] of later.entries()) {
                await index(...item);
                if ((i + 1) % 25 === 0 || i === later.length - 1)
                    void mutate(
                        (key) =>
                            Array.isArray(key) &&
                            (key[0] === "accountAccuracy" || key[0] === "game-report-stats"),
                    );
            }
        })();
}
export async function reportIndex() {
    importing ??= backfill().catch((e) => {
        importing = undefined;
        throw e;
    });
    await importing;
    return new Map(
        checked(await commands.reportIndex()).map(({ score, patterns }) => [
            score.hash,
            { ...score, patterns },
        ]),
    );
}
