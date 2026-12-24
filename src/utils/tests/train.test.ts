import { Chess } from "chessops/chess";
import { parseFen } from "chessops/fen";
import { describe, expect, it } from "vitest";
import {
    DRILLS,
    getTrainOutcome,
    isPlayableStart,
    pickTrainEngine,
    randomPosition,
} from "../train";

function material(fen: string) {
    return fen
        .split(" ")[0]
        .replace(/[^a-zA-Z]/g, "")
        .split("")
        .sort()
        .join("");
}

describe("train drills", () => {
    for (const drill of Object.values(DRILLS)) {
        it(`${drill.id}: every start is legal, White to move and distinct`, () => {
            expect(drill.positions.length).toBe(20);
            expect(new Set(drill.positions).size).toBe(drill.positions.length);
            const letters = { queen: "Q", rook: "R", bishop: "B", knight: "N" };
            const expected = `Kk${drill.pieces.map((p) => letters[p]).join("")}`;
            for (const fen of drill.positions) {
                expect({ fen, ok: isPlayableStart(fen) }).toEqual({ fen, ok: true });
                expect(material(fen)).toBe(expected.split("").sort().join(""));
            }
        });

        it(`${drill.id}: random starts are legal with the right pieces`, () => {
            let seed = 42;
            const random = () => {
                seed = (seed * 16807) % 2147483647;
                return seed / 2147483647;
            };
            for (let i = 0; i < 200; i++) {
                const fen = randomPosition(drill.id, () => true, random);
                expect({ fen, ok: isPlayableStart(fen) }).toEqual({ fen, ok: true });
                const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
                expect(pos.board.occupied.size()).toBe(drill.pieces.length + 2);
                for (const piece of drill.pieces) {
                    expect(pos.board[piece].size()).toBe(
                        drill.pieces.filter((p) => p === piece).length,
                    );
                }
            }
        });
    }
});

describe("getTrainOutcome", () => {
    it("detects checkmate", () => {
        expect(getTrainOutcome(["k7/1Q6/1K6/8/8/8/8/8 b - - 0 1"])).toBe("checkmate");
    });
    it("detects stalemate", () => {
        expect(getTrainOutcome(["k7/8/1Q6/8/8/8/8/2K5 b - - 0 1"])).toBe("stalemate");
        expect(getTrainOutcome(["8/8/8/8/8/8/7R/k1K5 b - - 1 1"])).toBe("stalemate");
    });
    it("detects a lost piece", () => {
        expect(getTrainOutcome(["8/8/8/4k3/8/8/8/K7 w - - 0 2"])).toBe("insufficient");
    });
    it("detects the fifty-move rule", () => {
        expect(getTrainOutcome(["8/8/8/4k3/8/8/8/KQ6 w - - 100 60"])).toBe("fifty");
    });
    it("detects threefold repetition", () => {
        const a = "8/8/8/4k3/8/8/8/KQ6 w - - 0 1";
        const b = "8/8/8/4k3/8/8/8/KQ6 b - - 1 1";
        expect(getTrainOutcome([a, b, a, b, a])).toBe("repetition");
        expect(getTrainOutcome([a, b, a])).toBeNull();
    });
    it("is null while the game goes on", () => {
        expect(getTrainOutcome([DRILLS.kqk.positions[0]])).toBeNull();
    });
});

describe("pickTrainEngine", () => {
    const base = { type: "local" as const, version: "", path: "x", id: "1" };
    it("prefers Stockfish", () => {
        const engines = [
            { ...base, name: "Komodo", id: "a" },
            { ...base, name: "Stockfish 17", id: "b" },
        ];
        expect(pickTrainEngine(engines)?.id).toBe("b");
    });
    it("falls back to the first local engine, or null", () => {
        expect(pickTrainEngine([{ ...base, name: "Komodo" }])?.name).toBe("Komodo");
        expect(pickTrainEngine([])).toBeNull();
    });
});
