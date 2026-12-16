import { createTreeStore } from "@/state/store/tree";
import { notationSegments, visibleVariations } from "@/utils/reports/variations";
import { describe, expect, test } from "vitest";
import {
    buildReport,
    engineSlug,
    fileTimestamp,
    formatGoMode,
    gameHash,
    mainLinePgn,
    parseReport,
    REPORT_FORMAT_VERSION,
    serializeReport,
    toListEntry,
} from "@/utils/reports/format";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const best = (cp: number, uci: string, san: string) => ({
    depth: 18,
    nodes: 1000,
    multipv: 1,
    nps: 1000,
    score: { value: { type: "cp" as const, value: cp }, wdl: null },
    uciMoves: [uci],
    sanMoves: [san],
});

function sampleReport() {
    return buildReport({
        gameHash: "abc",
        initialFen: START,
        moves: ["e2e4", "e7e5"],
        analysis: [
            { best: [best(30, "e2e4", "e4")], novelty: false, is_sacrifice: false },
            { best: [best(30, "e7e5", "e5")], novelty: false, is_sacrifice: false },
            { best: [best(40, "g1f3", "Nf3")], novelty: true, is_sacrifice: false },
        ],
        engine: { id: "sf", name: "Stockfish 17.1", version: "17.1", path: "/engines/sf" },
        goMode: { t: "Depth", c: 18 },
        options: { reversed: true, annotateNovelties: false, multiPv: 2 },
        bookPlies: 0,
        players: { white: "Luka", black: "Bot" },
        date: new Date("2026-11-29T05:40:12.345Z"),
    });
}

describe("game hash", () => {
    test("is a stable sha-256 of the FEN and the moves", async () => {
        const a = await gameHash(START, ["e2e4", "e7e5"]);
        expect(a).toMatch(/^[0-9a-f]{64}$/);
        expect(await gameHash(`${START} `, ["e2e4", "e7e5"])).toBe(a);
        expect(await gameHash(START, ["e2e4", "c7c5"])).not.toBe(a);
        expect(await gameHash(START, [])).not.toBe(a);
    });
});

describe("report format", () => {
    test("builds ids, pgn and summary", () => {
        const report = sampleReport();
        expect(report.version).toBe(REPORT_FORMAT_VERSION);
        expect(report.id).toBe("2026-11-29T05-40-12Z-stockfish-17-1");
        expect(report.pgn).toBe("1. e4 e5");
        expect(report.classified).toHaveLength(2);
        expect(report.classified[0].classification).toBe("best");
        expect(report.summary.white.counts.best).toBe(1);
    });

    test("round-trips through compact JSON and still reads indented files", () => {
        const report = sampleReport();
        expect(serializeReport(report)).not.toContain("\n");
        const parsed = parseReport(serializeReport(report));
        expect(parsed).toEqual(report);
        expect(parseReport(JSON.stringify(report, null, 2))).toEqual(report);
        expect(toListEntry(parsed)).toMatchObject({
            id: report.id,
            engineName: "Stockfish 17.1",
            gameHash: "abc",
        });
    });

    test("older reports are classified again from their engine analysis", () => {
        const report = sampleReport();
        const old = JSON.parse(serializeReport(report));
        // An older rule set: a "forced" category and stale counts.
        old.classified[0].classification = "forced";
        old.summary.white.counts = { ...old.summary.white.counts, forced: 2, best: 1 };
        const parsed = parseReport(JSON.stringify(old));
        expect(parsed.classified.map((m) => m.classification)).toEqual(
            report.classified.map((m) => m.classification),
        );
        expect(parsed.summary).toEqual(report.summary);
        expect("forced" in parsed.summary.white.counts).toBe(false);
    });

    test("rejects other versions and broken files", () => {
        const report = sampleReport();
        expect(() => parseReport(JSON.stringify({ ...report, version: 99 }))).toThrow(
            "Unsupported report format version",
        );
        expect(() => parseReport(JSON.stringify({ version: REPORT_FORMAT_VERSION }))).toThrow(
            "Invalid report file",
        );
        expect(() => parseReport("not json")).toThrow(SyntaxError);
    });

    test("helpers", () => {
        expect(engineSlug("Lc0 v0.31 (BT4)")).toBe("lc0-v0-31-bt4");
        expect(engineSlug("???")).toBe("engine");
        expect(fileTimestamp(new Date("2026-01-02T03:04:05.678Z"))).toBe("2026-01-02T03-04-05Z");
        expect(formatGoMode({ t: "Time", c: 1500 })).toBe("1.5s/move");
        expect(formatGoMode({ t: "Depth", c: 20 })).toBe("depth 20");
        expect(
            mainLinePgn([
                { san: "e5", halfMoves: 2 },
                { san: "Nf3", halfMoves: 3 },
            ]),
        ).toBe("1... e5 2. Nf3");
    });
});

test("adaptive reports keep the time cap when saved and listed", () => {
    const report = sampleReport();
    report.goMode = { t: "Time", c: 5000 };
    report.options.adaptive = true;
    const entry = toListEntry(parseReport(serializeReport(report)));
    expect(formatGoMode(entry.goMode, entry.adaptive)).toBe("≤ 5s/move");
    expect(formatGoMode({ t: "Depth", c: 15 }, true)).toBe("depth 15");
});

test("only a Miss adds a permanent line, preserving the actual branch indices", () => {
    const store = createTreeStore();
    const report = sampleReport();
    store.getState().makeMoves({ payload: ["e4", "e5"] });
    store.getState().goToStart();
    store.getState().makeMove({ payload: "c4", exploratory: true });
    const { root, position } = store.getState();
    expect(visibleVariations(root, [], position).map((v) => v.index)).toEqual([1]);
    store.getState().goToStart();
    expect(visibleVariations(root, [], store.getState().position)).toEqual([]);

    const move = report.classified[0];
    move.bestSan = "d4";
    move.bestUci = "d2d4";
    const line = report.analysis[0].best[0];
    line.sanMoves = ["d4", "d5"];
    line.uciMoves = ["d2d4", "d7d5"];
    const apply = () =>
        store.getState().addAnalysis(report.analysis, {
            showVariations: true,
            classified: report.classified,
        });
    move.classification = "mistake";
    apply();
    expect(store.getState().root.children).toHaveLength(2);
    move.classification = "miss";
    apply();
    apply();
    const updated = store.getState().root;
    expect(updated.children.map((c) => c.san)).toEqual(["e4", "c4", "d4"]);
    expect(updated.children[2].children[0].san).toBe("d5");
    expect(visibleVariations(updated, [], [0], report).map((v) => v.index)).toEqual([2]);
    expect(visibleVariations(updated, [], [1], report).map((v) => v.index)).toEqual([1, 2]);
    const other = sampleReport();
    expect(visibleVariations(updated, [], [0], other)).toEqual([]);
});

test("a fork goes below the full move pair and a final white move stays unpaired", () => {
    const store = createTreeStore();
    store.getState().makeMoves({ payload: ["e4", "e5", "Nf3"] });
    store.getState().goToStart();
    store.getState().makeMove({ payload: "d4", exploratory: true });
    const { root, position } = store.getState();
    const rows = notationSegments(root, position, null, true, true);
    expect(rows).toMatchObject([
        { type: "row", moveNumber: 1, whitePath: [0], blackPath: [0, 0] },
        { type: "variations", parentPath: [], variations: [{ index: 1 }] },
        { type: "row", moveNumber: 2, whitePath: [0, 0, 0], blackPath: [] },
    ]);
    expect(notationSegments(root, [0], null, true, true)).toEqual([rows[0], rows[2]]);
});
