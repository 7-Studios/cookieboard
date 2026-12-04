import { type Color, opposite, parseUci, type Role } from "chessops";
import { attacks } from "chessops/attacks";
import type { Position } from "chessops/chess";
import { normalizeMove } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import type { ScoreValue } from "@/bindings";
import { positionFromFen } from "@/utils/chessops";
import { type ClassificationConfig, CLASSIFICATION_CONFIG } from "./config";
import {
    type Classification,
    type ClassifiedMove,
    emptyCounts,
    type GameClassification,
    type PlayerSummary,
} from "./types";

/** Minimal shape of one entry returned by `commands.analyzeGame` (one per position). */
export interface PositionAnalysis {
    best: {
        score: { value: ScoreValue };
        uciMoves: string[];
        sanMoves: string[];
    }[];
    novelty: boolean;
    is_sacrifice: boolean;
}

export interface ClassifyInput {
    initialFen: string;
    /** Main line in UCI, as sent to the engine. */
    moves: string[];
    /** `analysis[i]` describes the position after `i` moves (0 = initial position). */
    analysis: PositionAnalysis[];
    /** Number of opening plies considered theory ("Book"). */
    bookPlies?: number;
    config?: Partial<ClassificationConfig>;
}

const CP_CEILING = 1000;

/** Lichess win% for a white-relative centipawn value. */
export function winPercentFromCp(cp: number): number {
    const clamped = Math.max(-CP_CEILING, Math.min(CP_CEILING, cp));
    return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/** Mate-in-n for `color` (n > 0), or null; scores are from white's point of view. */
function mateFor(score: ScoreValue | null | undefined, color: Color): number | null {
    if (!score || score.type !== "mate" || score.value === 0) return null;
    const n = color === "white" ? score.value : -score.value;
    return n > 0 ? n : null;
}

/**
 * The move keeps a forced mate no slower than the engine's: mate in n before, so
 * the engine's line leaves mate in n - 1; the move must leave mate in n - 1 or less.
 */
export function keepsForcedMate(
    before: ScoreValue | null | undefined,
    after: ScoreValue | null | undefined,
    color: Color,
): boolean {
    const n = mateFor(before, color);
    const m = mateFor(after, color);
    return n !== null && m !== null && m <= n - 1;
}

/** Win% (0–100) for `color`, given a score from white's point of view. Mate = 100/0. */
export function winPercent(score: ScoreValue, color: Color): number {
    let white: number;
    if (score.type === "mate") {
        white = score.value > 0 ? 100 : score.value < 0 ? 0 : 50;
    } else if (score.type === "dtz") {
        white = score.value > 0 ? 100 : score.value < 0 ? 0 : 50;
    } else {
        white = winPercentFromCp(score.value);
    }
    return color === "white" ? white : 100 - white;
}

/** Lichess move accuracy from the mover's win% before and after the move. */
export function moveAccuracy(winBefore: number, winAfter: number): number {
    const diff = Math.max(0, winBefore - winAfter);
    const raw = 103.1668 * Math.exp(-0.04354 * diff) - 3.1669 + 1;
    return Math.max(0, Math.min(100, raw));
}

function bucket(win: number, cfg: ClassificationConfig): -1 | 0 | 1 {
    if (win >= cfg.winningAt) return 1;
    if (win <= cfg.losingAt) return -1;
    return 0;
}

interface MoveFacts {
    ply: number;
    legalMoves: number;
    isBook: boolean;
    isBest: boolean;
    isSacrifice: boolean;
    winBefore: number;
    winAfter: number;
    loss: number;
    /** Win% for the mover if the engine's second choice were played. */
    secondBestWin: number | null;
    /** How much the opponent's previous move gave away (from their point of view). */
    opponentPrevLoss: number | null;
    /**
     * Win% for the mover before the opponent's previous move (where they stood
     * before any gift), or null for the first analysed move.
     */
    baselineWin: number | null;
    /** Material, in pawns, the engine's best line wins for the mover (0 if none). */
    missedMaterial: number;
    /** The engine's best move forks a piece worth more than the forking piece. */
    missedFork: boolean;
}

/** Pure decision table. Exported for unit tests. */
export function classifyMove(f: MoveFacts, cfg: ClassificationConfig): Classification {
    // The only legal move is the engine move (chess.com's ten categories have no "forced").
    if (f.legalMoves === 1) return "best";
    // Book only while the move stays sound: a theory move that throws away more than
    // a Good move would is classified on its own (chess.com: 4...Nc6 Inaccuracy).
    if (f.isBook && f.loss < cfg.good) return "book";

    if (
        f.isSacrifice &&
        f.loss < cfg.excellent &&
        f.winAfter >= cfg.brilliantMinWinAfter &&
        f.winBefore < cfg.brilliantMaxWinBefore
    ) {
        return "brilliant";
    }

    if (
        f.isBest &&
        f.secondBestWin !== null &&
        f.winBefore - f.secondBestWin >= cfg.greatSecondBestGap &&
        bucket(f.winAfter, cfg) !== bucket(f.secondBestWin, cfg)
    ) {
        return "great";
    }

    if (f.isBest) return "best";
    if (f.loss < cfg.excellent) return "excellent";
    if (f.loss < cfg.good) return "good";

    // Miss: the engine's line won material (a free piece, a hanging piece) or its best
    // move was a fork, and the move let it go. Luka: the situation decides, even when
    // the drop is blunder-sized, and missing a fork is a Miss even if the opponent could
    // bail out with an exchange.
    if (f.loss >= cfg.missMinLoss && (f.missedMaterial >= cfg.missMinMaterial || f.missedFork)) {
        return "miss";
    }

    // Miss: the opponent just gave something away and the move does not take it,
    // but does not lose anything by itself either: the mover ends up about where
    // they were before the gift (chess.com: a missed free piece or winning tactic).
    if (
        f.loss >= cfg.missMinLoss &&
        f.opponentPrevLoss !== null &&
        f.opponentPrevLoss >= cfg.missOpponentErrorMin &&
        f.baselineWin !== null &&
        f.winAfter >= f.baselineWin - cfg.missMaxOwnLoss
    ) {
        return "miss";
    }

    if (f.loss < cfg.inaccuracy) return "inaccuracy";
    if (f.loss < cfg.mistake) return "mistake";
    return "blunder";
}

const PIECE_VALUE = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 } as const;

function materialBalance(pos: Position, color: Color): number {
    let total = 0;
    for (const role of Object.keys(PIECE_VALUE) as Role[]) {
        total +=
            (pos.board.pieces(color, role).size() -
                pos.board.pieces(opposite(color), role).size()) *
            PIECE_VALUE[role];
    }
    return total;
}

/**
 * Material, in pawns, the side to move wins along `uciMoves` (the engine's line)
 * within `maxPlies`. Measured after each opponent reply, but only once no capture
 * follows, so a trade in progress (Bxc6 bxc6) is not counted as a gain.
 */
export function lineMaterialGain(fen: string, uciMoves: string[], maxPlies: number): number {
    const [pos] = positionFromFen(fen);
    if (!pos) return 0;
    const color = pos.turn;
    const start = materialBalance(pos, color);
    let gain = 0;
    const n = Math.min(maxPlies, uciMoves.length);
    for (let i = 0; i < n; i++) {
        const parsed = parseUci(uciMoves[i]);
        if (!parsed) break;
        const move = normalizeMove(pos, parsed);
        if (!pos.isLegal(move)) break;
        pos.play(move);
        if (i % 2 === 1) {
            gain = materialBalance(pos, color) - start;
            const next = uciMoves[i + 1] ? parseUci(uciMoves[i + 1]) : undefined;
            if (!next || !("from" in next)) return gain;
            const target = pos.board.get(next.to);
            const piece = pos.board.get(next.from);
            const isCapture =
                (target !== undefined && target.color !== pos.turn) ||
                (piece?.role === "pawn" && pos.epSquare === next.to);
            if (!isCapture) return gain;
        }
    }
    return gain;
}

/**
 * The move attacks at least two non-pawn enemy pieces, one of them worth more than
 * the moving piece (king = 100): a fork such as a knight on the queen and a bishop.
 */
export function bestMoveForks(fen: string, uci: string): boolean {
    const [pos] = positionFromFen(fen);
    const parsed = parseUci(uci);
    if (!pos || !parsed) return false;
    const move = normalizeMove(pos, parsed);
    if (!pos.isLegal(move)) return false;
    const color = pos.turn;
    pos.play(move);
    const piece = pos.board.get(move.to);
    if (!piece) return false;
    const value = (role: Role) => (role === "king" ? 100 : PIECE_VALUE[role]);
    const targets = [
        ...attacks(piece, move.to, pos.board.occupied).intersect(pos.board[opposite(color)]),
    ]
        .map((sq) => pos.board.get(sq)?.role)
        .filter((role): role is Role => role !== undefined && role !== "pawn");
    return targets.length >= 2 && targets.some((role) => value(role) > value(piece.role));
}

function stdDev(xs: number[]): number {
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}

function harmonic(xs: number[]): number {
    if (xs.length === 0) return 0;
    return xs.length / xs.reduce((a, b) => a + 1 / Math.max(1, b), 0);
}

/**
 * Game accuracy: the Lichess formula (mean of a volatility-weighted mean and a
 * harmonic mean of the per-move accuracies) averaged with the plain mean.
 */
export function gameAccuracy(
    moves: ClassifiedMove[],
    initialWhiteWin: number,
): {
    white: number;
    black: number;
} {
    const whiteWins = [initialWhiteWin];
    for (const m of moves) {
        const last = whiteWins[whiteWins.length - 1];
        whiteWins.push(
            m.winAfter === null ? last : m.color === "white" ? m.winAfter : 100 - m.winAfter,
        );
    }

    const windowSize = Math.max(2, Math.min(8, Math.floor(moves.length / 10)));
    const windows: number[][] = [];
    if (whiteWins.length >= windowSize) {
        for (let i = 0; i < windowSize - 2; i++) windows.push(whiteWins.slice(0, windowSize));
        for (let i = 0; i + windowSize <= whiteWins.length; i++) {
            windows.push(whiteWins.slice(i, i + windowSize));
        }
    }
    const weights = moves.map((_, i) =>
        windows[i] ? Math.max(0.5, Math.min(12, stdDev(windows[i]))) : 1,
    );

    const result = { white: 0, black: 0 };
    for (const color of ["white", "black"] as const) {
        let weighted = 0;
        let weightSum = 0;
        const accs: number[] = [];
        moves.forEach((m, i) => {
            if (m.color !== color || m.accuracy === null) return;
            weighted += m.accuracy * weights[i];
            weightSum += weights[i];
            accs.push(m.accuracy);
        });
        if (accs.length > 0) {
            const lichess = (weighted / weightSum + harmonic(accs)) / 2;
            const mean = accs.reduce((a, b) => a + b, 0) / accs.length;
            // Lichess' formula alone punishes a single blunder hard in short games;
            // averaging it with the plain mean matched chess.com's accuracy (72.4 /
            // 58.9 vs 72.9 / 58.5 on luk7otemido x yoyo9761321).
            result[color] = (lichess + mean) / 2;
        }
    }
    return result;
}

/** Classifies every move of the analysed main line. */
export function classifyGame(input: ClassifyInput): GameClassification {
    const cfg: ClassificationConfig = { ...CLASSIFICATION_CONFIG, ...input.config };
    const [initialPos] = positionFromFen(input.initialFen);
    const moves: ClassifiedMove[] = [];
    const white: PlayerSummary = { accuracy: 0, counts: emptyCounts() };
    const black: PlayerSummary = { accuracy: 0, counts: emptyCounts() };
    if (!initialPos) return { moves, white, black };

    const rootHalfMoves = initialPos.turn === "black" ? 1 : 0;
    const pos = initialPos;
    let prevLoss: number | null = null;
    /** The opponent's win% before their previous move. */
    let prevWinBefore: number | null = null;

    for (let i = 0; i < input.moves.length; i++) {
        const ply = i + 1;
        const color = pos.turn;
        const fenBefore = makeFen(pos.toSetup());
        const legalMoves = [...pos.allDests().values()].reduce((n, d) => n + d.size(), 0);
        const parsed = parseUci(input.moves[i]);
        if (!parsed) break;
        const move = normalizeMove(pos, parsed);
        const san = makeSan(pos, move);
        pos.play(move);
        const fenAfter = makeFen(pos.toSetup());

        const before = input.analysis[i]?.best ?? [];
        const afterEntry = input.analysis[i + 1];

        let scoreAfter: ScoreValue | null = afterEntry?.best[0]?.score.value ?? null;
        let winAfter: number | null = scoreAfter ? winPercent(scoreAfter, color) : null;
        if (winAfter === null && pos.isEnd()) {
            // The engine does not analyse finished positions.
            winAfter = pos.isCheckmate() ? 100 : 50;
            // Checkmate has no engine score (winAfter carries the result).
            scoreAfter = pos.isCheckmate() ? null : { type: "cp", value: 0 };
        }

        const winBefore = before[0] ? winPercent(before[0].score.value, color) : null;
        const bestSan = before[0]?.sanMoves[0] ?? null;
        const bestUci = before[0]?.uciMoves[0] ?? null;

        let classification: Classification | null = null;
        let loss: number | null = null;
        let accuracy: number | null = null;

        if (winBefore !== null && winAfter !== null) {
            loss = Math.max(0, winBefore - winAfter);
            accuracy = moveAccuracy(winBefore, winAfter);
            classification = classifyMove(
                {
                    ply,
                    legalMoves,
                    isBook: ply <= (input.bookPlies ?? 0),
                    // The engine's move, or one just as good: a checkmate, or keeping a
                    // forced mate at least as fast as the engine's line. A move that only
                    // keeps a saturated eval (or a slower mate) is not Best.
                    isBest:
                        (bestSan !== null && bestSan === san) ||
                        pos.isCheckmate() ||
                        keepsForcedMate(before[0]?.score.value, scoreAfter, color),
                    isSacrifice: afterEntry?.is_sacrifice ?? false,
                    winBefore,
                    winAfter,
                    loss,
                    secondBestWin: before[1] ? winPercent(before[1].score.value, color) : null,
                    opponentPrevLoss: prevLoss,
                    baselineWin: prevWinBefore === null ? null : 100 - prevWinBefore,
                    missedMaterial: before[0]
                        ? lineMaterialGain(fenBefore, before[0].uciMoves, cfg.missLineDepth)
                        : 0,
                    missedFork: before[0]?.uciMoves[0]
                        ? bestMoveForks(fenBefore, before[0].uciMoves[0])
                        : false,
                },
                cfg,
            );
            (color === "white" ? white : black).counts[classification]++;
        }
        prevLoss = loss;
        prevWinBefore = winBefore;

        moves.push({
            ply,
            halfMoves: rootHalfMoves + ply,
            color,
            uci: input.moves[i],
            san,
            fenBefore,
            fenAfter,
            classification,
            winBefore,
            winAfter,
            loss,
            accuracy,
            scoreAfter,
            bestSan,
            bestUci,
        });
    }

    const initialScore = input.analysis[0]?.best[0]?.score.value;
    const accuracy = gameAccuracy(moves, initialScore ? winPercent(initialScore, "white") : 50);
    white.accuracy = accuracy.white;
    black.accuracy = accuracy.black;

    return { moves, white, black };
}

/** Lookup key used to attach a classified move to a tree node. */
export function classificationKey(halfMoves: number, fen: string): string {
    return `${halfMoves}|${fen}`;
}
