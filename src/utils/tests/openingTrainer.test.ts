import { parseUci } from "chessops";
import { Chess } from "chessops/chess";
import { makeFen, parseFen } from "chessops/fen";
import { describe, expect, it } from "vitest";
import {
    bookExpansion,
    bookKey,
    bookLines,
    decodeScore,
    encodeScore,
    type EngineLine,
    evalDecided,
    type OpeningBook,
    opponentCandidates,
    pickOpponentMove,
    scoreCp,
    SESSION_PLIES,
    sessionEnd,
    summarize,
    theoryMoves,
} from "../openingTrainer";
import enUS from "../../translation/en-US.json";
import ptBR from "../../translation/pt-BR.json";
import {
    BASE_VARIATION,
    pickTrainVariation,
    RANDOM_VARIATION,
    TRAIN_OPENINGS,
} from "../trainOpenings";

function line(uci: string, cp: number): EngineLine {
    return { score: { value: { type: "cp", value: cp } }, uciMoves: [uci], sanMoves: [uci] };
}

/** White to move; scores from White's view, best first. */
const LINES = [
    line("e2e4", 40),
    line("d2d4", 35),
    line("g1f3", 30),
    line("c2c4", 25),
    line("b1c3", 0), // loses 40: still below TOP_MAX_LOSS, but 5th
    line("g2g3", -20), // loses 60: a common mistake
    line("f2f4", -110), // loses 150: a mistake, beginner only
    line("g2g4", -400), // a blunder: never
];

describe("opening data", () => {
    it("has four openings for each side", () => {
        expect(TRAIN_OPENINGS.filter((o) => o.side === "white")).toHaveLength(4);
        expect(TRAIN_OPENINGS.filter((o) => o.side === "black")).toHaveLength(4);
        expect(new Set(TRAIN_OPENINGS.map((o) => o.id)).size).toBe(TRAIN_OPENINGS.length);
    });

    it.each(TRAIN_OPENINGS)("$name is a legal line", (opening) => {
        const moves = theoryMoves(opening);
        expect(moves).toHaveLength(opening.line.length);
        const pos = Chess.default();
        for (const m of moves) {
            const move = parseUci(m.uci)!;
            expect(pos.isLegal(move)).toBe(true);
            pos.play(move);
        }
        // The user plays the last move of the line, or it ends on the opponent's
        // move with the user to move next.
        const last = moves[moves.length - 1];
        expect([last.color, pos.turn]).toContain(opening.side);
    });

    it.each(TRAIN_OPENINGS)("$name: the prelude ends with the user's defining move", (opening) => {
        expect(opening.prelude).toBeGreaterThanOrEqual(1);
        expect(opening.prelude).toBeLessThanOrEqual(opening.line.length);
        expect(theoryMoves(opening)[opening.prelude - 1].color).toBe(opening.side);
    });

    it.each(TRAIN_OPENINGS)("$name: variations extend the line", (opening) => {
        expect(opening.variations.length).toBeGreaterThanOrEqual(3);
        expect(new Set(opening.variations.map((v) => v.id)).size).toBe(opening.variations.length);
        for (const v of opening.variations) {
            expect([RANDOM_VARIATION, BASE_VARIATION]).not.toContain(v.id);
            expect(v.line.slice(0, opening.line.length)).toEqual(opening.line);
            expect(v.line.length).toBeGreaterThan(opening.line.length);
            expect(theoryMoves(v)).toHaveLength(v.line.length);
            expect(enUS.translation).toHaveProperty([`Train.Variation.${opening.id}.${v.id}`]);
            expect(ptBR.translation).toHaveProperty([`Train.Variation.${opening.id}.${v.id}.Desc`]);
        }
    });

    it("picks the asked variation, the original mode, or a random one other than the last", () => {
        const opening = TRAIN_OPENINGS[0];
        const [a, b] = opening.variations;
        expect(pickTrainVariation(opening, b.id)?.id).toBe(b.id);
        expect(pickTrainVariation(opening, BASE_VARIATION)).toBeUndefined();
        for (let i = 0; i < 20; i++) {
            const v = pickTrainVariation(opening, RANDOM_VARIATION, a.id);
            expect(v?.id).not.toBe(a.id);
        }
        expect(pickTrainVariation(opening, RANDOM_VARIATION, undefined, () => 0)?.id).toBe(a.id);
    });

    it("rejects an illegal line", () => {
        expect(() => theoryMoves({ line: ["e4", "e4"] })).toThrow(/Illegal move 2/);
    });
});

describe("opponent move choice", () => {
    it("beginner: the 4 best moves and up to 2 common mistakes, never a blunder", () => {
        const c = opponentCandidates(LINES, "white", "beginner");
        expect(c.filter((x) => x.kind === "top").map((x) => x.uci)).toEqual([
            "e2e4",
            "d2d4",
            "g1f3",
            "c2c4",
        ]);
        expect(c.filter((x) => x.kind === "error").map((x) => x.uci)).toEqual(["g2g3", "f2f4"]);
        expect(c.map((x) => x.uci)).not.toContain("g2g4");
    });

    it("intermediate: the 4 best moves and at most 1 lighter inaccuracy", () => {
        const c = opponentCandidates(LINES, "white", "intermediate");
        expect(c.map((x) => x.uci)).toEqual(["e2e4", "d2d4", "g1f3", "c2c4", "g2g3"]);
        const error = c.find((x) => x.kind === "error")!;
        expect(error.weight).toBeLessThan(
            Math.min(...c.filter((x) => x.kind === "top").map((x) => x.weight)),
        );
    });

    it("advanced: the 3 best moves, the best weighted most", () => {
        const c = opponentCandidates(LINES, "white", "advanced");
        expect(c.map((x) => x.uci)).toEqual(["e2e4", "d2d4", "g1f3"]);
        expect(c[0].weight).toBeGreaterThan(c[1].weight + c[2].weight);
    });

    it("drops top lines that already lose too much", () => {
        const lines = [line("e2e4", 100), line("d2d4", 90), line("g1f3", 20)];
        const c = opponentCandidates(lines, "white", "advanced");
        expect(c.map((x) => x.uci)).toEqual(["e2e4", "d2d4"]);
    });

    it("reads the scores from the side to move", () => {
        // Black to move: lower White scores are better for Black.
        const lines = [line("e7e5", -20), line("c7c5", -10), line("a7a5", 200)];
        const c = opponentCandidates(lines, "black", "beginner");
        expect(c.map((x) => x.uci)).toEqual(["e7e5", "c7c5"]);
        expect(c[1].loss).toBe(10);
    });

    it("picks by weight", () => {
        expect(pickOpponentMove(LINES, "white", "advanced", () => 0)?.uci).toBe("e2e4");
        expect(pickOpponentMove(LINES, "white", "advanced", () => 0.999)?.uci).toBe("g1f3");
        expect(pickOpponentMove([], "white", "advanced")).toBeNull();
    });

    it("picks every candidate sometimes and nothing else", () => {
        let seed = 1;
        const random = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };
        const seen = new Set<string>();
        for (let i = 0; i < 2000; i++)
            seen.add(pickOpponentMove(LINES, "white", "beginner", random)!.uci);
        expect([...seen].sort()).toEqual(["c2c4", "d2d4", "e2e4", "f2f4", "g1f3", "g2g3"].sort());
    });
});

describe("scores", () => {
    it("handles mates", () => {
        expect(scoreCp({ type: "mate", value: 3 }, "white")).toBeGreaterThan(50_000);
        expect(scoreCp({ type: "mate", value: 3 }, "black")).toBeLessThan(-50_000);
        expect(scoreCp({ type: "mate", value: 2 }, "white")).toBeGreaterThan(
            scoreCp({ type: "mate", value: 5 }, "white"),
        );
        for (const s of [
            { type: "mate", value: 4 },
            { type: "mate", value: -2 },
            { type: "cp", value: -35 },
        ] as const) {
            expect(decodeScore(encodeScore(s))).toEqual(s);
        }
    });
});

describe("session end", () => {
    it("ends at move 15, on a stable decided evaluation, or when the game ends", () => {
        expect(sessionEnd({ plies: SESSION_PLIES, evals: [], gameOver: false })).toBe("moves");
        expect(sessionEnd({ plies: 12, evals: [20, 320, 350], gameOver: false })).toBe("eval");
        expect(sessionEnd({ plies: 12, evals: [-320, 350], gameOver: false })).toBeNull();
        expect(sessionEnd({ plies: 12, evals: [400], gameOver: false })).toBeNull();
        expect(sessionEnd({ plies: 5, evals: [], gameOver: true })).toBe("game");
        expect(evalDecided([-310, -500])).toBe(true);
    });

    it("summarises the user's moves", () => {
        const s = summarize([
            { ply: 1, san: "e4", classification: "book", accuracy: 100, bestSan: "e4" },
            { ply: 3, san: "Nf3", classification: "best", accuracy: 100, bestSan: "Nf3" },
            { ply: 5, san: "h3", classification: "inaccuracy", accuracy: 70, bestSan: "Bc4" },
        ]);
        expect(s.counts).toEqual({ book: 1, best: 1, inaccuracy: 1 });
        expect(s.accuracy).toBeCloseTo(88.8, 1);
        expect(summarize([]).accuracy).toBeNull();
    });
});

const books = import.meta.glob<OpeningBook>("../../data/openingBook/*.json", {
    import: "default",
    eager: true,
});

describe("precomputed opening books", () => {
    it("has a book for every opening", () => {
        for (const o of TRAIN_OPENINGS) {
            expect(Object.keys(books)).toContain(`../../data/openingBook/${o.id}.json`);
        }
    });

    it.each(TRAIN_OPENINGS)("$name: positions and moves are legal and reachable", (opening) => {
        const book = books[`../../data/openingBook/${opening.id}.json`];
        expect(book?.positions).toBeTypeOf("object");
        if (!book) return;
        const ends = [opening.line, ...opening.variations.map((v) => v.line)].map((line) => {
            const pos = Chess.default();
            for (const m of theoryMoves({ line })) pos.play(parseUci(m.uci)!);
            return pos;
        });

        // Walk the book from the end of the theory line (and of each variation) along its expansion.
        const seen = new Set<string>();
        const stack = [...ends];
        while (stack.length > 0) {
            const p = stack.pop()!;
            const fen = bookKey(makeFen(p.toSetup()))!;
            if (seen.has(fen)) continue;
            seen.add(fen);
            const entry = book.positions[fen];
            if (!entry) continue;
            const lines = bookLines(entry, makeFen(p.toSetup()));
            expect(lines).toHaveLength(entry.length);
            for (const uci of bookExpansion(lines, p.turn, p.turn !== opening.side)) {
                const child = p.clone();
                child.play(parseUci(uci)!);
                stack.push(child);
            }
        }

        for (const [key, entry] of Object.entries(book.positions)) {
            const setup = parseFen(`${key} 0 1`);
            expect(setup.isOk).toBe(true);
            const p = Chess.fromSetup(setup.unwrap());
            expect(p.isOk).toBe(true);
            expect(entry.length).toBeGreaterThan(0);
            for (const [uci] of entry) {
                expect(p.unwrap().isLegal(parseUci(uci)!)).toBe(true);
            }
            // Every stored position is reachable from the theory lines.
            expect(seen.has(key)).toBe(true);
        }
    });
});
