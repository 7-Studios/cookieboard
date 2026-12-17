// @vitest-environment node
import { beforeEach, expect, test, vi } from "vitest";
import { buildReport, serializeReport } from "@/utils/reports/format";
import { readReport, writeReport, removeDetails } from "@/utils/reports/files";
import { indexReport, storedStats, summarize } from "@/utils/reports/archive";
import { commands } from "@/bindings";

const files = new Map<string, Uint8Array>();
const write = (name: string, data: Uint8Array) => files.set(name, data);
vi.mock("@tauri-apps/plugin-fs", () => ({
    BaseDirectory: { AppData: 1 },
    mkdir: vi.fn(),
    writeFile: (name: string, data: Uint8Array) => write(name, data),
    writeTextFile: (name: string, data: string) => write(name, new TextEncoder().encode(data)),
    exists: (name: string) => files.has(name),
    readFile: (name: string) => files.get(name),
    readTextFile: (name: string) => new TextDecoder().decode(files.get(name)),
    rename: (from: string, to: string) => {
        files.set(to, files.get(from)!);
        files.delete(from);
    },
    remove: (name: string) => files.delete(name),
}));
vi.mock("@/bindings", () => ({ commands: { storeSummary: vi.fn(), reportDetails: vi.fn() } }));
const hash = "a".repeat(64);
const game = buildReport({
    initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    gameHash: hash,
    moves: ["e2e4", "e7e5"],
    analysis: [30, 10, 20].map((cp) => ({
        best: [
            {
                depth: 14,
                nodes: 2,
                multipv: 1,
                nps: 10,
                score: { value: { type: "cp" as const, value: cp }, wdl: null },
                uciMoves: [],
                sanMoves: [],
            },
        ],
        novelty: false,
        is_sacrifice: false,
    })),
    bookPlies: 0,
    options: { multiPv: 2, annotateNovelties: false, reversed: true },
    goMode: { t: "Time", c: 3000 },
    engine: { name: "Stockfish", id: "sf", path: "", version: "19" },
});
beforeEach(() => {
    files.clear();
    vi.clearAllMocks();
});
test("automatic gzip and manual legacy files coexist, pruning only removes automatic details", async () => {
    const bytes = await writeReport({ ...game, id: "automatic" });
    expect(bytes).toBeLessThan(serializeReport(game).length);
    await writeReport(game, false);
    expect(files.size).toBe(2);
    expect((await readReport("reports/" + hash + "/automatic.json.gz")).summary).toEqual(
        game.summary,
    );
    await removeDetails(hash, "automatic");
    expect(files.size).toBe(1);
    expect((await readReport("reports/" + hash + "/" + game.id + ".json")).summary).toEqual(
        game.summary,
    );
});
test("archived statistics are usable without full files", async () => {
    vi.mocked(commands.storeSummary).mockResolvedValue({ status: "ok", data: null });
    const score = await indexReport(game);
    expect(score?.white).toEqual(game.summary.white.accuracy);
    const details = JSON.parse(vi.mocked(commands.storeSummary).mock.calls[0][1]);
    expect(details.white.averageCpLoss).toBe(20);
    expect(details.black.averageCpLoss).toBe(10);
    expect(details.phases.opening.white).toBe(game.classified[0].accuracy);
    expect(details.analysis).toBeUndefined();
    vi.mocked(commands.reportDetails).mockResolvedValue({
        status: "ok",
        data: JSON.stringify(details),
    });
    const stats = await storedStats(hash, {});
    expect(stats?.black.counts).toEqual(game.summary.black.counts);
    expect(stats?.black.accuracy).toBe(score?.black);
});
test("a side with no evaluated moves does not get a zero accuracy in the index", () => {
    expect(
        summarize({ ...game, classified: game.classified.slice(0, 1) }).black.accuracy,
    ).toBeNull();
});
