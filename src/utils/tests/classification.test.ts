import { describe, expect, test } from "vitest";
import type { ScoreValue } from "@/bindings";
import {
    bestMoveForks,
    classifyGame,
    classifyMove,
    gameAccuracy,
    lineMaterialGain,
    moveAccuracy,
    type PositionAnalysis,
    winPercent,
    winPercentFromCp,
} from "@/utils/classification/classify";
import { CLASSIFICATION_CONFIG } from "@/utils/classification/config";
import { isSacrifice } from "@/utils/classification/sacrifice";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const cfg = { ...CLASSIFICATION_CONFIG };

const cp = (value: number): ScoreValue => ({ type: "cp", value });
const mate = (value: number): ScoreValue => ({ type: "mate", value });

function pos(
    lines: [score: ScoreValue, uci: string, san: string][],
    isSacrifice = false,
): PositionAnalysis {
    return {
        best: lines.map(([value, uci, san]) => ({
            score: { value },
            uciMoves: [uci],
            sanMoves: [san],
        })),
        novelty: false,
        is_sacrifice: isSacrifice,
    };
}

const facts = {
    ply: 10,
    legalMoves: 20,
    isBook: false,
    isBest: false,
    isSacrifice: false,
    winBefore: 50,
    winAfter: 50,
    loss: 0,
    secondBestWin: null,
    opponentPrevLoss: null,
    baselineWin: null,
    missedMaterial: 0,
    missedFork: false,
};

describe("win percent", () => {
    test("uses the Lichess curve", () => {
        expect(winPercentFromCp(0)).toBeCloseTo(50);
        expect(winPercentFromCp(100)).toBeCloseTo(59.1, 1);
        expect(winPercentFromCp(-300)).toBeCloseTo(24.9, 1);
    });

    test("mate is 100/0 and flips for black", () => {
        expect(winPercent(mate(3), "white")).toBe(100);
        expect(winPercent(mate(3), "black")).toBe(0);
        expect(winPercent(mate(-2), "black")).toBe(100);
        expect(winPercent(cp(100), "black")).toBeCloseTo(100 - winPercentFromCp(100));
    });

    test("move accuracy is ~100 without loss and drops with loss", () => {
        expect(moveAccuracy(60, 60)).toBe(100);
        expect(moveAccuracy(60, 40)).toBeLessThan(45);
        expect(moveAccuracy(40, 60)).toBe(100);
    });
});

describe("classifyMove thresholds", () => {
    test.each([
        [1, "excellent"],
        [3, "good"],
        [7, "inaccuracy"],
        [15, "mistake"],
        [20, "blunder"],
        [45, "blunder"],
    ] as const)("loss %d is %s", (loss, expected) => {
        expect(classifyMove({ ...facts, loss, winAfter: 50 - loss }, cfg)).toBe(expected);
    });

    test("engine's first choice is best", () => {
        expect(classifyMove({ ...facts, isBest: true }, cfg)).toBe("best");
    });

    test("the only legal move is best; book only while the move stays sound", () => {
        expect(classifyMove({ ...facts, legalMoves: 1, loss: 30 }, cfg)).toBe("best");
        expect(classifyMove({ ...facts, isBook: true, loss: 2.8 }, cfg)).toBe("book");
        // chess.com: 4...Nc6 (theory, but -9.4) is an Inaccuracy, not Book.
        expect(classifyMove({ ...facts, isBook: true, loss: 9.4 }, cfg)).toBe("inaccuracy");
    });

    test("missing a gift that the move does not pay for is a miss, not a blunder", () => {
        // Losing side: the opponent hangs a piece (30 -> 65) and the move does not take
        // it but loses nothing else (back to 30). Was a Blunder under the old >= 70 rule.
        const f = {
            ...facts,
            winBefore: 65,
            winAfter: 30,
            loss: 35,
            opponentPrevLoss: 35,
            baselineWin: 30,
        };
        expect(classifyMove(f, cfg)).toBe("miss");
        // A little worse than before the gift still counts as a miss.
        expect(classifyMove({ ...f, winAfter: 26, loss: 39 }, cfg)).toBe("miss");
        // Without the opponent's error it stays a blunder.
        expect(classifyMove({ ...f, opponentPrevLoss: 2 }, cfg)).toBe("blunder");
    });

    test("a move that also loses something by itself is graded by its loss", () => {
        // Evyy007 x luk7otemido: 9...exd5 skips 9...Bxb4 and also hangs the a5 knight,
        // ending far below where Black stood before 9.Qd2 (47.5 -> 13.5).
        const f = {
            ...facts,
            winBefore: 76.1,
            winAfter: 13.5,
            loss: 62.6,
            opponentPrevLoss: 29,
            baselineWin: 47.5,
        };
        expect(classifyMove(f, cfg)).toBe("blunder");
    });

    test("brilliant needs a sound sacrifice in a non-trivial position", () => {
        const sac = { ...facts, isSacrifice: true, isBest: true, winBefore: 60, winAfter: 60 };
        expect(classifyMove(sac, cfg)).toBe("brilliant");
        expect(classifyMove({ ...sac, winBefore: 99, winAfter: 99 }, cfg)).toBe("best");
        expect(classifyMove({ ...sac, winBefore: 40, winAfter: 40 }, cfg)).toBe("best");
        expect(classifyMove({ ...sac, isBest: false, loss: 3, winAfter: 57 }, cfg)).toBe("good");
        // Winning easily without it too.
        expect(classifyMove({ ...sac, winBefore: 91, winAfter: 91, secondBestWin: 90 }, cfg)).toBe(
            "best",
        );
    });

    test("great is the only good move and changes the expected result", () => {
        const only = { ...facts, isBest: true, winBefore: 75, winAfter: 75, secondBestWin: 45 };
        expect(classifyMove(only, cfg)).toBe("great");
        // Second best also wins: same outcome bucket, so just best.
        expect(classifyMove({ ...only, secondBestWin: 72 }, cfg)).toBe("best");
        // Small gap.
        expect(classifyMove({ ...only, secondBestWin: 68 }, cfg)).toBe("best");
    });

    test("miss: failing to punish an opponent error", () => {
        const miss = {
            ...facts,
            winBefore: 85,
            winAfter: 70,
            loss: 15,
            opponentPrevLoss: 25,
            baselineWin: 60,
        };
        expect(classifyMove(miss, cfg)).toBe("miss");
        expect(classifyMove({ ...miss, opponentPrevLoss: 2 }, cfg)).toBe("mistake");
        // No minimum win% any more: a gift missed from a worse position is a miss too.
        expect(classifyMove({ ...miss, winBefore: 60, winAfter: 45, baselineWin: 45 }, cfg)).toBe(
            "miss",
        );
        // No upper bound on the give-back while the move itself loses nothing.
        expect(classifyMove({ ...miss, loss: 25, winAfter: 60 }, cfg)).toBe("miss");
        expect(classifyMove({ ...miss, loss: 30, winAfter: 55 }, cfg)).toBe("inaccuracy");
        // Ending well below the pre-gift position: the move cost something by itself.
        expect(
            classifyMove(
                { ...miss, loss: 30, winAfter: 55, baselineWin: 70, opponentPrevLoss: 15 },
                cfg,
            ),
        ).toBe("mistake");
    });

    test.each([
        [0, "miss"],
        [4.99, "miss"],
        [5, "inaccuracy"],
        [10, "mistake"],
        [20, "blunder"],
    ] as const)("grades the independent loss of %d points as %s", (ownLoss, expected) => {
        const move = {
            ...facts,
            baselineWin: 50,
            opponentPrevLoss: 35,
            winBefore: 85,
            winAfter: 50 - ownLoss,
            loss: 35 + ownLoss,
        };
        expect(classifyMove(move, cfg)).toBe(expected);
        expect(classifyMove({ ...move, missedMaterial: 5 }, cfg)).toBe(expected);
        expect(classifyMove({ ...move, missedFork: true }, cfg)).toBe(expected);
    });

    test("only concrete tactics qualify for Miss between 5 and 10 points", () => {
        const move = {
            ...facts,
            baselineWin: 84,
            opponentPrevLoss: 10,
            winBefore: 94,
            winAfter: 89,
            loss: 5,
        };
        expect(classifyMove(move, cfg)).toBe("inaccuracy");
        expect(classifyMove({ ...move, missedMaterial: 1 }, cfg)).toBe("miss");
        expect(classifyMove({ ...move, missedFork: true }, cfg)).toBe("miss");
        expect(classifyMove({ ...move, missedFork: true, loss: 4.99, winAfter: 89.01 }, cfg)).toBe(
            "good",
        );
        expect(
            classifyMove({ ...move, missedMaterial: 3, baselineWin: 94, opponentPrevLoss: 0 }, cfg),
        ).toBe("inaccuracy");
    });

    test("missing material or a fork cannot hide a loss without an opponent error", () => {
        const move = { ...facts, baselineWin: 50, opponentPrevLoss: 0, winAfter: 25, loss: 25 };
        expect(classifyMove({ ...move, missedMaterial: 1 }, cfg)).toBe("blunder");
        expect(classifyMove({ ...move, missedFork: true }, cfg)).toBe("blunder");
    });

    test("isolated positions still recognize tactical misses without a baseline", () => {
        const missed = { ...facts, loss: 40, winBefore: 55, winAfter: 15, missedMaterial: 1 };
        expect(classifyMove(missed, cfg)).toBe("miss");
        expect(classifyMove({ ...missed, missedMaterial: 0 }, cfg)).toBe("blunder");
        expect(classifyMove({ ...missed, missedMaterial: 0, missedFork: true }, cfg)).toBe("miss");
    });
});

describe("bestMoveForks", () => {
    test("a knight hitting queen and bishop is a fork", () => {
        // Loupi_Lebroye game before 13.Nxg6: Ne4 hits Qf6 and Bd6.
        const fen = "rn2k2r/pp3pp1/2pbpqnp/8/3P3N/2N3P1/PPPBQP1P/R4RK1 w kq - 5 13";
        expect(bestMoveForks(fen, "c3e4")).toBe(true);
    });

    test("a knight hitting two pawns is not", () => {
        // Nd3 hits the c5 and e5 pawns.
        const fen = "4k3/8/8/2p1p3/8/8/5N2/4K3 w - - 0 1";
        expect(bestMoveForks(fen, "f2d3")).toBe(false);
    });

    test("a rook hitting a knight and a bishop is not", () => {
        const fen = "4k3/8/8/1n4b1/8/8/8/R3K3 w - - 0 1";
        expect(bestMoveForks(fen, "a1a5")).toBe(false);
    });
});

describe("isSacrifice", () => {
    test("offering a piece the opponent can take is one", () => {
        // Greek gift: Bxh7+ gives a bishop for a pawn.
        const greek = "rnbq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R1BQK2R w KQ - 0 7";
        expect(isSacrifice(greek, "d3h7")).toBe(true);
        expect(isSacrifice(greek, "e1g1")).toBe(false);
    });

    // luk7otemido x xadrezdechampagnat, 2026-12-28: these four were Brilliant, though the
    // black queen is attacked, the captures are trades and nothing is given up.
    test.each([
        ["1r3rk1/pb1Q1pp1/1pn1pq1p/2b5/1PB1P3/P1N2N2/2P2PPP/R4RK1 b - - 0 12", "f8d8"],
        ["1r1r2k1/pbQ2pp1/1pn1pq1p/2b5/1PB1P3/P1N2N2/2P2PPP/R4RK1 b - - 2 13", "c5d6"],
        ["1b1r2k1/pb3pp1/1pn1pq1p/8/1PB5/P1N2N2/2P2PPP/3R1RK1 b - - 1 16", "d8d1"],
        ["1b4k1/pb3pp1/1pn1pq1p/8/1PB5/P1N2N2/2P2PPP/3R2K1 b - - 0 17", "c6e5"],
    ])("skipping a capture or trading is not (%s %s)", (fen, uci) => {
        expect(isSacrifice(fen, uci)).toBe(false);
    });
});

describe("lineMaterialGain", () => {
    test("taking a free pawn wins 1", () => {
        const fen = "rnbqkbnr/ppp2ppp/8/3pp3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3";
        expect(lineMaterialGain(fen, ["f3e5", "g8f6", "d2d3"], 6)).toBe(1);
    });

    test("an even exchange wins nothing", () => {
        const fen = "r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4";
        expect(lineMaterialGain(fen, ["b5c6", "d7c6", "e1g1", "f7f6"], 6)).toBe(0);
    });

    test("a trade in progress is not counted until it ends", () => {
        // Bxc6 dxc6 Nxe5: the knight takes the pawn after the trade.
        const fen = "r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4";
        expect(lineMaterialGain(fen, ["b5c6", "d7c6", "f3e5", "d8d4", "e5f3"], 6)).toBe(1);
    });
});

describe("classifyGame", () => {
    test("26.Kxb2 misses Rxd2 and independently hangs the queen on f3", () => {
        const before = pos([[cp(662), "d1d2", "Rxd2"]]);
        before.best[0].uciMoves.push("b2f6", "c2c3");
        const result = classifyGame({
            initialFen: "r3k3/pp2p3/2p1N1pp/q7/2n5/5Q2/PbP2PPP/1K1R3R b - - 2 25",
            moves: ["c4d2", "b1b2"],
            analysis: [pos([[cp(0), "b2f6", "Bf6"]]), before, pos([[cp(-903), "d2f3", "Nxf3"]])],
        });
        expect(result.moves[1].classification).toBe("blunder");
        expect(result.moves[1].bestSan).toBe("Rxd2");
        expect(result.moves[1].loss).toBeGreaterThan(88);
        expect(result.white.counts.blunder).toBe(1);
        expect(result.white.counts.miss).toBe(0);
    });

    test("classifies a short game and attaches node keys", () => {
        // 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6?? 4. Qxf7#
        const moves = ["e2e4", "e7e5", "d1h5", "b8c6", "f1c4", "g8f6", "h5f7"];
        const analysis: PositionAnalysis[] = [
            pos([
                [cp(30), "e2e4", "e4"],
                [cp(25), "d2d4", "d4"],
            ]),
            pos([
                [cp(30), "e7e5", "e5"],
                [cp(35), "c7c5", "c5"],
            ]),
            pos([
                [cp(30), "g1f3", "Nf3"],
                [cp(20), "d2d4", "d4"],
            ]),
            pos([
                [cp(0), "b8c6", "Nc6"],
                [cp(10), "g8f6", "Nf6"],
            ]),
            pos([
                [cp(0), "f1c4", "Bc4"],
                [cp(-10), "f1b5", "Bb5"],
            ]),
            pos([
                [cp(0), "g7g6", "g6"],
                [cp(40), "d8e7", "Qe7"],
            ]),
            pos([[mate(1), "h5f7", "Qxf7#"]]),
        ];
        const result = classifyGame({ initialFen: START, moves, analysis, bookPlies: 2 });

        expect(result.moves.map((m) => m.classification)).toEqual([
            "book",
            "book",
            "good",
            "best",
            "best",
            "blunder",
            "best",
        ]);
        expect(result.moves[6].winAfter).toBe(100);
        expect(result.moves[0].halfMoves).toBe(1);
        expect(result.moves[0].fenAfter).toBe(
            "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
        );
        expect(result.black.counts.blunder).toBe(1);
        expect(result.white.counts.best).toBe(2);
        expect(result.white.accuracy).toBeGreaterThan(result.black.accuracy);
    });

    test("only legal move counts as best", () => {
        // Ka1 is checked by the a8 rook; a2 is on the file and b2 is covered by the d3 knight.
        const fen = "r6k/8/8/8/8/3n4/8/K7 w - - 0 1";
        const result = classifyGame({
            initialFen: fen,
            moves: ["a1b1"],
            analysis: [pos([[cp(-900), "a1b1", "Kb1"]]), pos([[cp(-900), "a8a1", "Ra1+"]])],
        });
        expect(result.moves[0].classification).toBe("best");
    });

    test("a checkmate is best even when the engine named another mate", () => {
        // Back-rank mate: Ra8# and Re8# both mate; the engine names Re8#.
        const fen = "6k1/5ppp/8/8/8/8/5PPP/R3R1K1 w - - 0 1";
        const result = classifyGame({
            initialFen: fen,
            moves: ["a1a8"],
            analysis: [
                pos([
                    [mate(1), "e1e8", "Re8#"],
                    [mate(1), "a1a8", "Ra8#"],
                ]),
            ],
        });
        expect(result.moves[0].san).toBe("Ra8#");
        expect(result.moves[0].loss).toBe(0);
        expect(result.moves[0].classification).toBe("best");
    });

    test("keeping a forced mate is best only when it is no slower than the engine's", () => {
        // Mate in 3 before (Re8+ line); Ra7 leaves mate in 3: slower, so not Best.
        const fen = "6k1/5ppp/8/8/8/8/5PPP/R3R1K1 w - - 0 1";
        const slower = classifyGame({
            initialFen: fen,
            moves: ["a1a7"],
            analysis: [pos([[mate(3), "e1e8", "Re8+"]]), pos([[mate(3), "e1e8", "Re8+"]])],
        });
        expect(slower.moves[0].classification).toBe("excellent");
        // Leaving mate in 2 keeps the engine's pace: Best.
        const kept = classifyGame({
            initialFen: fen,
            moves: ["a1a7"],
            analysis: [pos([[mate(3), "e1e8", "Re8+"]]), pos([[mate(2), "e1e8", "Re8+"]])],
        });
        expect(kept.moves[0].classification).toBe("best");
    });

    test("a saturated eval alone does not make a move Best", () => {
        const fen = "6k1/5ppp/8/8/8/8/5PPP/R3R1K1 w - - 0 1";
        const result = classifyGame({
            initialFen: fen,
            moves: ["a1a7"],
            analysis: [pos([[cp(1500), "e1e8", "Re8+"]]), pos([[cp(1400), "e1e8", "Re8+"]])],
        });
        expect(result.moves[0].classification).not.toBe("best");
    });
});

describe("gameAccuracy", () => {
    test("perfect play is 100%", () => {
        const moves = Array.from({ length: 20 }, (_, i) => ({
            color: i % 2 === 0 ? "white" : "black",
            accuracy: 100,
        })) as never;
        const acc = gameAccuracy(moves);
        expect(acc.white).toBeCloseTo(100);
        expect(acc.black).toBeCloseTo(100);
    });
});

test("one blunder in a good game costs less than steady errors", () => {
    const side = (losses: number[]) =>
        gameAccuracy(
            losses.map((l) => ({ color: "white" as const, accuracy: moveAccuracy(100, 100 - l) })),
        ).white;
    // Losses of two games chess.com reviewed: 85.5 (the last move allowed mate) and 35.7.
    const oneBlunder = side([1, 6, 1, 1, 8, 3, 1, 0, 0, 4, 0, 0, 0, 9, 0, 0, 2, 0, 3, 4, 94]);
    const steady = side([
        1, 0, 1, 5, 2, 3, 1, 3, 39, 28, 3, 3, 8, 15, 0, 26, 19, 18, 23, 22, 27, 0, 25, 2, 0, 0, 3,
        4,
    ]);
    expect(oneBlunder).toBeGreaterThan(75);
    expect(steady).toBeLessThan(50);
});

describe("phaseAccuracy", () => {
    test("splits moves by phase and color", async () => {
        const { phaseAccuracy } = await import("@/utils/classification/phases");
        const moves = [
            { ply: 1, color: "white" as const, accuracy: 100 },
            { ply: 2, color: "black" as const, accuracy: 80 },
            { ply: 3, color: "white" as const, accuracy: 60 },
            { ply: 4, color: "black" as const, accuracy: null },
            { ply: 5, color: "white" as const, accuracy: 50 },
        ];
        // middlegame starts at move index 2 (ply 3), endgame at index 4 (ply 5)
        const acc = phaseAccuracy(moves, 2, 4);
        expect(acc.opening.white).toBeCloseTo(100);
        expect(acc.opening.black).toBeCloseTo(80);
        expect(acc.middlegame.white).toBeCloseTo(60);
        expect(acc.middlegame.black).toBeNull();
        expect(acc.endgame.white).toBeCloseTo(50);
        expect(acc.endgame.black).toBeNull();
        expect(phaseAccuracy(moves, null, null).opening.white).toBeCloseTo(66.9, 1);
    });
});
