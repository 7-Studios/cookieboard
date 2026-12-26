import type { BestMoves, GoMode } from "@/bindings";
import { classifyGame, type PositionAnalysis } from "@/utils/classification/classify";
import {
    type ClassifiedMove,
    emptyCounts,
    normalizeClassification,
    type PlayerSummary,
} from "@/utils/classification/types";
import type { TFunction } from "i18next";
import { formatNumber } from "@/utils/format";

export const REPORT_FORMAT_VERSION = 1;

export interface ReportEngineInfo {
    id: string;
    name: string;
    version: string | null;
    path: string;
}

export interface ReportOptions {
    reversed: boolean;
    annotateNovelties: boolean;
    multiPv: number;
    adaptive?: boolean;
    threads?: number;
    hashMb?: number;
    showVariations?: boolean;
}

/** Raw per-position analysis as produced by `commands.analyzeGame`. */
export interface StoredPositionAnalysis extends PositionAnalysis {
    best: BestMoves[];
}

/** A saved game report. Manual runs have separate files. Automatic runs share a single slot per line. */
export interface GameReport {
    version: typeof REPORT_FORMAT_VERSION;
    /** File stem, either `<timestamp>-<engine slug>` or `automatic`. */
    id: string;
    gameHash: string;
    createdAt: string;
    initialFen: string;
    /** Main line (UCI) that was analysed. */
    moves: string[];
    /** Main line as numbered SAN, e.g. "1. e4 e5 2. Nf3". */
    pgn: string;
    players: { white: string | null; black: string | null };
    engine: ReportEngineInfo;
    goMode: GoMode;
    options: ReportOptions;
    bookPlies: number;
    /** `analysis[i]`: engine output for the position after `i` moves. */
    analysis: StoredPositionAnalysis[];
    /** Classified moves (one per ply) with score, best move and accuracy. */
    classified: ClassifiedMove[];
    summary: { white: PlayerSummary; black: PlayerSummary };
}

/** Light entry used to list saved reports without keeping every file in memory. */
export interface ReportListEntry {
    id: string;
    gameHash: string;
    createdAt: string;
    engineName: string;
    goMode: GoMode;
    adaptive?: boolean;
    whiteAccuracy: number;
    blackAccuracy: number;
}

function toHex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
}

/** SHA-256 of the initial FEN and the main line moves. Identifies the game. */
export async function gameHash(initialFen: string, moves: string[]): Promise<string> {
    const data = new TextEncoder().encode(`${initialFen.trim()}\n${moves.join(" ")}`);
    return toHex(await crypto.subtle.digest("SHA-256", data));
}

export function engineSlug(name: string): string {
    const slug = name
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return slug || "engine";
}

/** Filesystem-safe ISO timestamp: 2026-11-29T05-40-12Z. */
export function fileTimestamp(date: Date): string {
    return date
        .toISOString()
        .replace(/\.\d{3}Z$/, "Z")
        .replace(/:/g, "-");
}

export function reportFileName(report: Pick<GameReport, "id">): string {
    return `${report.id}.json`;
}

export function reportDirectory(gameHashValue: string): string {
    return `reports/${gameHashValue}`;
}

export function mainLinePgn(classified: Pick<ClassifiedMove, "san" | "halfMoves">[]): string {
    return classified
        .map((m, i) => {
            const number = Math.ceil(m.halfMoves / 2);
            if (m.halfMoves % 2 === 1) return `${number}. ${m.san}`;
            return i === 0 ? `${number}... ${m.san}` : m.san;
        })
        .join(" ");
}

/** Pass `t` to translate; without it the text is in English. */
export function formatGoMode(goMode: GoMode, adaptive = false, t?: TFunction): string {
    switch (goMode.t) {
        case "Depth":
            return t ? t("Report.GoMode.Depth", { n: goMode.c }) : `depth ${goMode.c}`;
        case "Time":
            return (
                (adaptive ? "≤ " : "") +
                (goMode.c >= 1000 ? `${goMode.c / 1000}s` : `${goMode.c}ms`) +
                (t ? t("Report.GoMode.PerMove") : "/move")
            );
        case "Nodes":
            return t
                ? t("Report.GoMode.Nodes", { n: formatNumber(goMode.c) })
                : `${goMode.c.toLocaleString("en")} nodes`;
        case "PlayersTime":
            return t ? t("Report.GoMode.PlayersTime") : "players time";
        case "Infinite":
            return t ? t("GoMode.Infinite") : "infinite";
    }
}

/** Builds a report from the raw engine output. Pure, so it can be unit tested. */
export function buildReport(params: {
    gameHash: string;
    initialFen: string;
    moves: string[];
    analysis: StoredPositionAnalysis[];
    engine: ReportEngineInfo;
    goMode: GoMode;
    options: ReportOptions;
    bookPlies: number;
    players?: { white: string | null; black: string | null };
    date?: Date;
}): GameReport {
    const date = params.date ?? new Date();
    const result = classifyGame({
        initialFen: params.initialFen,
        moves: params.moves,
        analysis: params.analysis,
        bookPlies: params.bookPlies,
    });
    return {
        version: REPORT_FORMAT_VERSION,
        id: `${fileTimestamp(date)}-${engineSlug(params.engine.name)}`,
        gameHash: params.gameHash,
        createdAt: date.toISOString(),
        initialFen: params.initialFen,
        moves: params.moves,
        pgn: mainLinePgn(result.moves),
        players: params.players ?? { white: null, black: null },
        engine: params.engine,
        goMode: params.goMode,
        options: params.options,
        bookPlies: params.bookPlies,
        analysis: params.analysis,
        classified: result.moves,
        summary: { white: result.white, black: result.black },
    };
}

export function serializeReport(report: GameReport): string {
    // Compact: indentation more than doubled the size. Older indented files still parse.
    return JSON.stringify(report);
}

export function parseReport(text: string): GameReport {
    const data = JSON.parse(text) as Partial<GameReport>;
    if (data.version !== REPORT_FORMAT_VERSION) {
        throw new Error(`Unsupported report format version: ${String(data.version)}`);
    }
    if (
        typeof data.id !== "string" ||
        typeof data.gameHash !== "string" ||
        typeof data.initialFen !== "string" ||
        !Array.isArray(data.moves) ||
        !Array.isArray(data.analysis) ||
        !Array.isArray(data.classified) ||
        !data.engine ||
        !data.summary
    ) {
        throw new Error("Invalid report file");
    }
    return reclassify(normalizeReport(data as GameReport));
}

/**
 * Classifies again from the stored engine analysis, so fixes to the rules (e.g.
 * any checkmate is Best) also apply to reports saved earlier.
 */
function reclassify(report: GameReport): GameReport {
    try {
        const result = classifyGame({
            initialFen: report.initialFen,
            moves: report.moves,
            analysis: report.analysis,
            bookPlies: report.bookPlies,
        });
        if (result.moves.length !== report.classified.length) return report;
        return {
            ...report,
            classified: result.moves,
            summary: { white: result.white, black: result.black },
        };
    } catch {
        return report;
    }
}

/** Maps categories from older reports ("forced") onto the current ten. */
function normalizeReport(report: GameReport): GameReport {
    const counts = (old: Record<string, number> | undefined) => {
        const out = emptyCounts();
        for (const [k, n] of Object.entries(old ?? {})) {
            const c = normalizeClassification(k);
            if (c) out[c] += n;
        }
        return out;
    };
    return {
        ...report,
        classified: report.classified.map((m) => ({
            ...m,
            classification: normalizeClassification(m.classification),
        })),
        summary: {
            white: { ...report.summary.white, counts: counts(report.summary.white.counts) },
            black: { ...report.summary.black, counts: counts(report.summary.black.counts) },
        },
    };
}

export function toListEntry(report: GameReport): ReportListEntry {
    return {
        id: report.id,
        gameHash: report.gameHash,
        createdAt: report.createdAt,
        engineName: report.engine.name,
        goMode: report.goMode,
        adaptive: report.options?.adaptive,
        whiteAccuracy: report.summary.white.accuracy,
        blackAccuracy: report.summary.black.accuracy,
    };
}
