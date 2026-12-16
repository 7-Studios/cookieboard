import { mutate } from "swr";
import {
    BaseDirectory,
    exists,
    mkdir,
    readDir,
    readTextFile,
    remove,
    writeTextFile,
} from "@tauri-apps/plugin-fs";
import {
    type GameReport,
    gameHash,
    parseReport,
    type ReportListEntry,
    reportDirectory,
    reportFileName,
    serializeReport,
    toListEntry,
} from "./format";

const options = { baseDir: BaseDirectory.AppData };

/** SWR key for the saved-report list of one game. */
export const reportsKey = (gameHashValue: string) => ["saved-reports", gameHashValue] as const;

/** Saves to `<app data>/reports/<game hash>/<timestamp>-<engine>.json`. */
export async function saveReport(report: GameReport): Promise<void> {
    const dir = reportDirectory(report.gameHash);
    await mkdir(dir, { ...options, recursive: true });
    await writeTextFile(`${dir}/${reportFileName(report)}`, serializeReport(report), options);
    void mutate((key) => Array.isArray(key) && key[0] === "accountAccuracy");
}

export async function loadReport(gameHash: string, id: string): Promise<GameReport> {
    const text = await readTextFile(`${reportDirectory(gameHash)}/${id}.json`, options);
    return parseReport(text);
}

export async function deleteReport(gameHash: string, id: string): Promise<void> {
    await remove(`${reportDirectory(gameHash)}/${id}.json`, options);
    void mutate((key) => Array.isArray(key) && key[0] === "accountAccuracy");
}

/** Saved reports for one game, newest first. Unreadable files are skipped. */
export async function listReports(gameHash: string): Promise<ReportListEntry[]> {
    const dir = reportDirectory(gameHash);
    if (!(await exists(dir, options))) return [];
    const entries = await readDir(dir, options);
    const reports: ReportListEntry[] = [];
    for (const entry of entries) {
        if (!entry.isFile || !entry.name.endsWith(".json")) continue;
        try {
            reports.push(
                toListEntry(parseReport(await readTextFile(`${dir}/${entry.name}`, options))),
            );
        } catch {
            // Ignore files that are not reports or use another format version.
        }
    }
    return reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * The hash that holds a game's saved reports. Normally the main line's own hash;
 * when it has none (moves were added to the end of the main line after the report
 * was made), the longest earlier part of the main line that has reports, so the
 * report does not disappear. Falls back to the full main line's hash.
 */
export async function resolveReportHash(initialFen: string, mainLine: string[]): Promise<string> {
    const full = await gameHash(initialFen, mainLine);
    if (await exists(reportDirectory(full), options)) return full;
    for (let n = mainLine.length - 1; n > 0; n--) {
        const hash = await gameHash(initialFen, mainLine.slice(0, n));
        if (await exists(reportDirectory(hash), options)) return hash;
    }
    return full;
}
