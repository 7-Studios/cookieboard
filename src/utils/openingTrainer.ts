import { type Color, makeUci, parseUci } from "chessops";
import { Chess } from "chessops/chess";
import { makeFen, parseFen } from "chessops/fen";
import { makeSan, parseSan } from "chessops/san";
import type { ScoreValue } from "@/bindings";
import type { Classification } from "./classification/types";
import type { TrainOpening } from "./trainOpenings";

// Only type imports from the app (and chessops): scripts/build-opening-book.ts
// runs this file with plain Node.

/** Opponent strength in the free phase of the opening trainer. */
export type OpeningLevel = "beginner" | "intermediate" | "advanced";

export const OPENING_LEVELS: OpeningLevel[] = ["beginner", "intermediate", "advanced"];

type LevelConfig = {
    /** How many of the engine's top lines the opponent picks from. */
    top: number;
    /** Weight of each top line, best first. */
    topWeights: number[];
    /** How many "common mistakes" (moves that lose errorRange cp) join the pool. */
    errors: number;
    errorWeight: number;
    /** Centipawn loss, against the best line, that counts as a common mistake. */
    errorRange: [number, number];
};

export const LEVEL_CONFIG: Record<OpeningLevel, LevelConfig> = {
    beginner: {
        top: 4,
        topWeights: [4, 3, 2, 2],
        errors: 2,
        errorWeight: 1.5,
        errorRange: [50, 200],
    },
    intermediate: {
        top: 4,
        topWeights: [5, 3, 2, 1.5],
        errors: 1,
        errorWeight: 0.75,
        errorRange: [50, 120],
    },
    advanced: {
        top: 3,
        topWeights: [6, 2, 1],
        errors: 0,
        errorWeight: 0,
        errorRange: [0, 0],
    },
};

/** A top line losing this much (cp) or more is not "one of the best moves". */
export const TOP_MAX_LOSS = 50;

/** Engine analysis used here: the shape of `BestMoves` from the bindings. */
export type EngineLine = {
    score: { value: ScoreValue };
    uciMoves: string[];
    sanMoves: string[];
};

const MATE_CP = 100_000;

/** Score in centipawns for `color` (scores are from White's point of view). */
export function scoreCp(score: ScoreValue, color: Color): number {
    let white: number;
    if (score.type === "mate" || score.type === "dtz") {
        if (score.value === 0) white = 0;
        else white = score.value > 0 ? MATE_CP - score.value : -MATE_CP - score.value;
    } else {
        white = score.value;
    }
    return color === "white" ? white : -white;
}

export type OpponentCandidate = {
    /** Index of the line in the engine's list. */
    index: number;
    uci: string;
    san: string;
    weight: number;
    /** Centipawns lost against the engine's best line. */
    loss: number;
    kind: "top" | "error";
};

/**
 * The moves the opponent chooses from, with their weights: the best `top` lines
 * (minus any that already lose TOP_MAX_LOSS) and, by level, a few common
 * mistakes (moves that lose errorRange cp, never a gross blunder).
 * `color` is the side to move (the opponent).
 */
export function opponentCandidates(
    lines: EngineLine[],
    color: Color,
    level: OpeningLevel,
): OpponentCandidate[] {
    const cfg = LEVEL_CONFIG[level];
    const valid = lines
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => line.uciMoves.length > 0);
    if (valid.length === 0) return [];
    const best = scoreCp(valid[0].line.score.value, color);
    const loss = (line: EngineLine) => Math.max(0, best - scoreCp(line.score.value, color));

    const out: OpponentCandidate[] = [];
    valid.slice(0, cfg.top).forEach(({ line, index }, i) => {
        const l = loss(line);
        if (i > 0 && l >= TOP_MAX_LOSS) return;
        out.push({
            index,
            uci: line.uciMoves[0],
            san: line.sanMoves[0] ?? line.uciMoves[0],
            weight: cfg.topWeights[i] ?? 1,
            loss: l,
            kind: "top",
        });
    });

    if (cfg.errors > 0) {
        const [min, max] = cfg.errorRange;
        const taken = new Set(out.map((c) => c.index));
        valid
            .filter(({ line, index }) => {
                const l = loss(line);
                return !taken.has(index) && l >= min && l <= max;
            })
            .slice(0, cfg.errors)
            .forEach(({ line, index }) =>
                out.push({
                    index,
                    uci: line.uciMoves[0],
                    san: line.sanMoves[0] ?? line.uciMoves[0],
                    weight: cfg.errorWeight,
                    loss: loss(line),
                    kind: "error",
                }),
            );
    }
    return out;
}

/** Weighted random pick among the opponent's candidates, or null without lines. */
export function pickOpponentMove(
    lines: EngineLine[],
    color: Color,
    level: OpeningLevel,
    random: () => number = Math.random,
): OpponentCandidate | null {
    const candidates = opponentCandidates(lines, color, level);
    if (candidates.length === 0) return null;
    const total = candidates.reduce((s, c) => s + c.weight, 0);
    let r = random() * total;
    for (const c of candidates) {
        r -= c.weight;
        if (r < 0) return c;
    }
    return candidates[candidates.length - 1];
}

export type TheoryMove = { san: string; uci: string; fenBefore: string; color: Color };

/** The opening's line as UCI moves, or an error naming the first illegal move. */
export function theoryMoves(opening: Pick<TrainOpening, "line">): TheoryMove[] {
    const pos = Chess.default();
    return opening.line.map((san, i) => {
        const move = parseSan(pos, san);
        if (!move) throw new Error(`Illegal move ${i + 1} (${san}) in the opening line`);
        const entry = {
            san,
            uci: makeUci(move),
            fenBefore: makeFen(pos.toSetup()),
            color: pos.turn,
        };
        pos.play(move);
        return entry;
    });
}

/** Full moves after which a session ends (both sides' 15th move). */
export const SESSION_PLIES = 30;
/** An evaluation beyond this (cp, either side) ends the session when it holds. */
export const DECIDED_CP = 300;

/**
 * The session is decided: the last `stable` evaluations (White's view, newest
 * last) are all beyond ±DECIDED_CP on the same side.
 */
export function evalDecided(evals: number[], stable = 2): boolean {
    if (evals.length < stable) return false;
    const last = evals.slice(-stable);
    return last.every((e) => e >= DECIDED_CP) || last.every((e) => e <= -DECIDED_CP);
}

export type SessionEnd = "moves" | "eval" | "game";

/** Why the session is over, or null while it goes on. */
export function sessionEnd(args: {
    plies: number;
    evals: number[];
    gameOver: boolean;
}): SessionEnd | null {
    if (args.gameOver) return "game";
    if (args.plies >= SESSION_PLIES) return "moves";
    if (evalDecided(args.evals)) return "eval";
    return null;
}

export type UserMoveRecord = {
    ply: number;
    san: string;
    classification: Classification;
    /** Lichess move accuracy (0–100); book moves count as 100. */
    accuracy: number;
    bestSan: string | null;
};

/** Moves where the trainer offers "Try again". */
export function isBadMove(c: Classification): boolean {
    return c === "inaccuracy" || c === "mistake" || c === "miss" || c === "blunder";
}

export function summarize(moves: UserMoveRecord[]) {
    const counts: Partial<Record<Classification, number>> = {};
    for (const m of moves) counts[m.classification] = (counts[m.classification] ?? 0) + 1;
    // meanAccuracy from classification/classify, repeated because of the import rule above.
    const logs = moves.reduce((sum, m) => sum + Math.log(Math.max(1, m.accuracy)), 0);
    const accuracy = moves.length === 0 ? null : Math.min(100, Math.exp(logs / moves.length));
    return { counts, accuracy };
}

/**
 * Precomputed opening book (src/data/openingBook/<id>.json, made by
 * scripts/build-opening-book.ts): for each position after the theory line, the
 * engine's top lines as [uci, score], score from White's point of view in cp
 * (mate in n encoded as ±(MATE_CP - n)).
 */
export type BookEntry = [uci: string, score: number][];
export type OpeningBook = { depth: number; positions: Record<string, BookEntry> };

/** Book key of a position: the FEN without the move counters, normalised by chessops. */
export function bookKey(fen: string): string | null {
    const setup = parseFen(fen);
    if (setup.isErr) return null;
    const pos = Chess.fromSetup(setup.value);
    if (pos.isErr) return null;
    return makeFen(pos.value.toSetup()).split(" ").slice(0, 4).join(" ");
}

export function encodeScore(score: ScoreValue): number {
    return scoreCp(score, "white");
}

export function decodeScore(n: number): ScoreValue {
    if (n > MATE_CP / 2) return { type: "mate", value: MATE_CP - n };
    if (n < -MATE_CP / 2) return { type: "mate", value: -MATE_CP - n };
    return { type: "cp", value: n };
}

/** The book entry as engine lines (with SAN) for the position `fen`. */
export function bookLines(entry: BookEntry, fen: string): EngineLine[] {
    const setup = parseFen(fen);
    if (setup.isErr) return [];
    const pos = Chess.fromSetup(setup.value);
    if (pos.isErr) return [];
    const out: EngineLine[] = [];
    for (const [uci, score] of entry) {
        const move = parseUci(uci);
        if (!move || !pos.value.isLegal(move)) continue;
        out.push({
            score: { value: decodeScore(score) },
            uciMoves: [uci],
            sanMoves: [makeSan(pos.value, move)],
        });
    }
    return out;
}

/** Moves of the user the book follows: the best ones that lose less than TOP_MAX_LOSS. */
export const BOOK_USER_MOVES = 3;

/**
 * Moves the book expands from a position: every move the opponent may pick at
 * any level (the beginner pool contains the others), or the user's good moves.
 */
export function bookExpansion(lines: EngineLine[], color: Color, opponent: boolean): string[] {
    if (opponent) return opponentCandidates(lines, color, "beginner").map((c) => c.uci);
    if (lines.length === 0) return [];
    const best = scoreCp(lines[0].score.value, color);
    return lines
        .slice(0, BOOK_USER_MOVES)
        .filter((l, i) => i === 0 || best - scoreCp(l.score.value, color) < TOP_MAX_LOSS)
        .map((l) => l.uciMoves[0]);
}

/** Lines with the first move's SAN computed here (the engine's may be missing or UCI). */
export function withSan(lines: EngineLine[], fen: string): EngineLine[] {
    const setup = parseFen(fen);
    if (setup.isErr) return lines;
    const pos = Chess.fromSetup(setup.value);
    if (pos.isErr) return lines;
    return lines.map((line) => {
        const move = line.uciMoves[0] ? parseUci(line.uciMoves[0]) : undefined;
        if (!move || !pos.value.isLegal(move)) return line;
        return { ...line, sanMoves: [makeSan(pos.value, move), ...line.sanMoves.slice(1)] };
    });
}

/** A line as text: "1. e4 e5 2. Nf3". */
export function formatLine(line: string[]): string {
    return line.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(" ");
}
