import { beforeEach, describe, expect, test, vi } from "vitest";
import { buildReport, gameHash, reportDirectory, serializeReport } from "@/utils/reports/format";
import { latestStockfishReportByHash } from "@/utils/reports/latest";

// vi.mock is hoisted above the imports.
const files = new Map<string, string>();
vi.mock("@tauri-apps/plugin-fs", () => ({
    BaseDirectory: { AppData: 0 },
    exists: async (dir: string) => [...files.keys()].some((f) => f.startsWith(`${dir}/`)),
    readDir: async (dir: string) =>
        [...files.keys()]
            .filter((f) => f.startsWith(`${dir}/`))
            .map((f) => ({ name: f.slice(dir.length + 1), isFile: true })),
    readTextFile: async (path: string) => files.get(path)!,
}));

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const line = (cp: number, uci: string, san: string) => ({
    depth: 18,
    nodes: 1,
    multipv: 1,
    nps: 1,
    score: { value: { type: "cp" as const, value: cp }, wdl: null },
    uciMoves: [uci],
    sanMoves: [san],
});

async function save(engine: string, date: string) {
    const moves = ["e2e4", "e7e5"];
    const hash = await gameHash(START, moves);
    const report = buildReport({
        gameHash: hash,
        initialFen: START,
        moves,
        analysis: [
            { best: [line(30, "e2e4", "e4")], novelty: false, is_sacrifice: false },
            { best: [line(30, "e7e5", "e5")], novelty: false, is_sacrifice: false },
            { best: [line(30, "g1f3", "Nf3")], novelty: false, is_sacrifice: false },
        ],
        engine: { id: engine, name: engine, version: null, path: "" },
        goMode: { t: "Depth", c: 18 },
        options: { reversed: true, annotateNovelties: false, multiPv: 1 },
        bookPlies: 0,
        date: new Date(date),
    });
    files.set(`${reportDirectory(hash)}/${report.id}.json`, serializeReport(report));
    return report;
}

describe("latest Stockfish report", () => {
    beforeEach(() => files.clear());

    test("none saved gives null", async () => {
        expect(
            await latestStockfishReportByHash(await gameHash(START, ["e2e4", "e7e5"])),
        ).toBeNull();
    });

    test("picks the newest Stockfish report and ignores other engines", async () => {
        await save("Stockfish 17", "2026-11-01T10:00:00Z");
        const newest = await save("Stockfish 17.1", "2026-11-20T10:00:00Z");
        await save("Lc0 v0.31", "2026-11-28T10:00:00Z");
        expect((await latestStockfishReportByHash(newest.gameHash))?.id).toBe(newest.id);
    });

    test("only other engines gives null", async () => {
        const lc0 = await save("Lc0 v0.31", "2026-11-28T10:00:00Z");
        expect(await latestStockfishReportByHash(lc0.gameHash)).toBeNull();
    });
});
