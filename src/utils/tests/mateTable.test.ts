import { Chess } from "chessops/chess";
import { makeFen, parseFen } from "chessops/fen";
import { beforeAll, describe, expect, it } from "vitest";
import {
    bestAttack,
    bestDefence,
    buildMateTable,
    type MateTable,
    movesToMate,
    pliesToMate,
    rateMoves,
} from "../mateTable";
import { DRILLS, type DrillId, getTrainOutcome, randomPosition } from "../train";

// The longest wins of these endings, known from endgame tablebases.
const LONGEST: Record<DrillId, number> = { kqk: 10, krk: 16, krrk: 7, kbbk: 19, kbnk: 33 };

function lehmer(seed: number) {
    let s = seed;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function position(fen: string) {
    return Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
}

for (const drill of Object.values(DRILLS)) {
    describe(`mate table of ${drill.id}`, () => {
        let table: MateTable;
        beforeAll(() => {
            table = buildMateTable(drill.pieces);
        }, 60_000);

        it("has the known longest win", () => {
            const longest = table.white.reduce((max, v) => Math.max(max, v), 0) - 1;
            expect(Math.ceil(longest / 2)).toBe(LONGEST[drill.id]);
        });

        it("wins every start, and perfect play mates in the promised moves", () => {
            for (const start of drill.positions) {
                const best = movesToMate(table, start);
                expect({ start, won: best !== null }).toEqual({ start, won: true });
                const pos = position(start);
                const fens = [start];
                const random = lehmer(7);
                while (getTrainOutcome(fens) === null) {
                    const fen = fens[fens.length - 1];
                    const move =
                        pos.turn === "white"
                            ? bestAttack(table, fen)
                            : bestDefence(table, fen, random);
                    expect(pos.isLegal(move!)).toBe(true);
                    pos.play(move!);
                    fens.push(makeFen(pos.toSetup()));
                }
                expect(getTrainOutcome(fens)).toBe("checkmate");
                expect(fens.length / 2).toBe(best);
            }
        });

        it("agrees with the rules of chess on random positions", () => {
            const random = lehmer(42);
            for (let i = 0; i < 300; i++) {
                const fen = randomPosition(drill.id, () => true, random);
                const pos = position(fen);
                const rated = rateMoves(table, fen);
                const legal = [...pos.allDests().values()].reduce((n, d) => n + d.size(), 0);
                expect(rated.length).toBe(legal);
                const plies = pliesToMate(table, fen);
                const wins = rated.flatMap((m) => (m.plies === null ? [] : [m.plies]));
                expect(plies).toBe(wins.length ? Math.min(...wins) + 1 : null);
                // One of White's moves, then every reply of the lone king.
                const move = rated[Math.floor(random() * rated.length)];
                pos.play(move);
                const next = makeFen(pos.toSetup());
                expect(pliesToMate(table, next)).toBe(move.plies);
                const replies = rateMoves(table, next);
                const all = [...pos.allDests().values()].reduce((n, d) => n + d.size(), 0);
                expect(replies.length).toBe(all);
                if (all === 0) continue;
                const expected = replies.some((r) => r.plies === null)
                    ? null
                    : Math.max(...replies.map((r) => r.plies!)) + 1;
                expect(move.plies).toBe(expected);
            }
        });

        if (drill.id === "krrk") {
            it("takes a hanging rook, and keeps solving the one that is left", () => {
                const fen = "8/8/8/3k4/4R3/8/8/R6K b - - 0 1";
                expect(bestDefence(table, fen)).toMatchObject({ from: 35, to: 28 });
                expect(movesToMate(table, "8/8/8/8/4k3/8/8/R6K w - - 0 2")).toBeGreaterThan(7);
            });
        }

        if (drill.id === "kbbk") {
            it("cannot win with two bishops of the same colour", () => {
                expect(movesToMate(table, "8/8/8/4k3/8/8/8/K1B1B3 w - - 0 1")).toBeNull();
            });
        }
    });
}
