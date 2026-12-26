import { expect, test, vi } from "vitest";
import { gradeMove, knownAnalysis } from "@/components/panels/analysis/report/gradeMove";
import type { LocalEngine } from "@/utils/engines";

const analyzeGame = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<unknown>>());
vi.mock("@/bindings", () => ({ commands: { analyzeGame } }));

const engine = { id: "sf", path: "/sf", settings: [] } as unknown as LocalEngine;
const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const f3 = "rnbqkbnr/pppppppp/8/8/8/5P2/PPPPP1PP/RNBQKBNR b KQkq - 0 1";
const line = (value: number, uciMoves: string[], sanMoves: string[]) => ({
    score: { value: { type: "cp", value }, wdl: null },
    uciMoves,
    sanMoves,
});
const position = (value: number, uci: string[], san: string[]) => ({
    best: [line(value, uci, san)],
    novelty: false,
    is_sacrifice: false,
});

test("a move is graded once by the engine, and the best line needs no engine", async () => {
    analyzeGame.mockResolvedValue({
        status: "ok",
        data: [position(30, ["e2e4", "e7e5"], ["e4", "e5"]), position(-900, ["e7e5"], ["e5"])],
    });
    const bad = {
        engine,
        id: "1",
        grand: null,
        fen: start,
        move: { uci: "f2f3", san: "f3", fen: f3 },
    };
    expect((await gradeMove(bad))?.classification).toBe("blunder");
    expect(knownAnalysis(f3)?.best[0].score.value.value).toBe(-900);
    await gradeMove(bad);
    expect(analyzeGame).toHaveBeenCalledTimes(1);

    const e4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const best = await gradeMove({ ...bad, move: { uci: "e2e4", san: "e4", fen: e4 } });
    expect(best?.classification).toBe("best");
    expect(analyzeGame).toHaveBeenCalledTimes(1);
});

test("a failed or cancelled analysis gives no grade", async () => {
    analyzeGame.mockResolvedValue({ status: "error", error: "cancelled" });
    const d4 = "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1";
    const move = { uci: "d2d4", san: "d4", fen: d4 };
    expect(await gradeMove({ engine, id: "2", grand: null, fen: start, move })).toBeNull();
});
