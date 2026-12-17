import { mutate } from "swr";
import { commands } from "@/bindings";
import { checked, indexReport } from "./archive";
import { reportFiles, readReport, removeDetails, writeReport } from "./files";
import { type GameReport, gameHash, type ReportListEntry, toListEntry } from "./format";

/** SWR key for the saved-report list of one game. */
export const reportsKey = (gameHashValue: string) => ["saved-reports", gameHashValue] as const;

export function refreshReports(hash: string) {
    void mutate(reportsKey(hash));
    void mutate(
        (key) =>
            Array.isArray(key) && (key[0] === "accountAccuracy" || key[0] === "game-report-stats"),
    );
}

export async function saveReport(report: GameReport, compress = true): Promise<void> {
    await writeReport(report, compress);
    await indexReport(report);
    refreshReports(report.gameHash);
}

export async function loadReport(hash: string, id: string): Promise<GameReport> {
    const path = (await reportFiles(hash)).find(
        (p) => p.endsWith("/" + id + ".json.gz") || p.endsWith("/" + id + ".json"),
    );
    if (!path) throw new Error("Report not found");
    return readReport(path);
}

export async function deleteReport(hash: string, id: string): Promise<void> {
    await removeDetails(hash, id);
    checked(await commands.forgetSummary(hash, id));
    refreshReports(hash);
}

/** Saved reports for one game, newest first. Unreadable files are skipped. */
export async function listReports(gameHash: string): Promise<ReportListEntry[]> {
    const reports: ReportListEntry[] = [];
    for (const path of await reportFiles(gameHash)) {
        try {
            reports.push(toListEntry(await readReport(path)));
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
    if ((await reportFiles(full)).length) return full;
    for (let n = mainLine.length - 1; n > 0; n--) {
        const hash = await gameHash(initialFen, mainLine.slice(0, n));
        if ((await reportFiles(hash)).length) return hash;
    }
    return full;
}
