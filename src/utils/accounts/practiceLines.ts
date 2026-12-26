import { opposite, parseUci, type Color, type NormalMove, type Role } from "chessops";
import { normalizeMove } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import type { BestMoves } from "@/bindings";
import { uciNormalize } from "@/utils/chess";
import { positionFromFen } from "@/utils/chessops";
import { readReport, reportFiles } from "@/utils/reports/files";
import type { GameReport } from "@/utils/reports/format";
import { pieceValue, winsMaterial } from "@/utils/reports/themes";
import type { Example } from "./weaknesses";

/** Whether `move` from `fen` is the engine's best move (compared as SAN, so castling notations agree). */
export function isBest(fen: string, move: NormalMove, best: string | null) {
    const [pos] = positionFromFen(fen);
    const target = best ? parseUci(best) : undefined;
    if (!pos || !target) return false;
    const played = normalizeMove(pos, move);
    if (!pos.isLegal(played)) return false;
    return makeSan(pos.clone(), played) === makeSan(pos.clone(), normalizeMove(pos, target));
}

/** The position after `move`, with the move's name and squares for the board to mark. */
export function afterMove(fen: string, move: NormalMove) {
    const [pos] = positionFromFen(fen);
    if (!pos) return null;
    const played = normalizeMove(pos, move) as NormalMove;
    if (!pos.isLegal(played)) return null;
    // Castling is a king-to-rook move in chessops; the badge belongs where the king lands.
    const san = makeSan(pos.clone(), played);
    const rank = played.to & ~7;
    const to = san.startsWith("O-O-O") ? rank + 2 : san.startsWith("O-O") ? rank + 6 : played.to;
    const from = played.from;
    const uci = uciNormalize(pos, played);
    pos.play(played);
    return {
        uci,
        fen: makeFen(pos.toSetup()),
        turn: pos.turn,
        check: pos.isCheck(),
        san,
        from,
        to,
    };
}
export type Step = NonNullable<ReturnType<typeof afterMove>>;

/** The position after a move in UCI notation, such as the engine's best one. */
export function afterBest(fen: string, best: string | null | undefined) {
    const move = best ? parseUci(best) : undefined;
    return move && "from" in move ? afterMove(fen, move) : null;
}

/** Every position of a line played from `fen`, up to the first move that can't be played. */
export function lineSteps(fen: string, moves: string[]): Step[] {
    const steps: Step[] = [];
    for (const uci of moves) {
        const step = afterBest(steps.at(-1)?.fen ?? fen, uci);
        if (!step) break;
        steps.push(step);
    }
    return steps;
}

/**
 * The saved report an error came from, or null when it is gone. Another analysis of the
 * game may prefer another move, and its lines would not match the exercise.
 */
export async function errorReport({ game, ply, uci, best }: Example): Promise<GameReport | null> {
    if (!game.report_hash || !best) return null;
    for (const path of await reportFiles(game.report_hash)) {
        const report = await readReport(path).catch(() => null);
        const move = report?.classified[ply - 1];
        if (move && move.uci === uci && move.bestUci === best) return report;
    }
    return null;
}

/** How far into a line the outcome of an error is looked for. */
const HORIZON = 9;
const ROLES: Role[] = ["queen", "rook", "bishop", "knight", "pawn"];
const quantity = (roles: Role[], role: Role) => roles.filter((r) => r === role).length;
const worth = (roles: Role[]) => roles.reduce((sum, role) => sum + pieceValue[role], 0);

/** Pieces `color` gives and takes along a line, once equal ones are traded off. */
export interface Trade {
    lost: Role[];
    won: Role[];
    /** Moves until the captures are over. */
    plies: number;
}

/**
 * The material `color` ends up losing (`sign` -1) or winning (1) in a line, at the first
 * point where the captures are over and nothing is taken back later. Null when it does
 * not come out behind (or ahead), or when a promotion makes a count of pieces misleading.
 */
export function lineTrade(fen: string, moves: string[], color: Color, sign: 1 | -1): Trade | null {
    const [pos] = positionFromFen(fen);
    if (!pos) return null;
    const lost: Role[] = [];
    const won: Role[] = [];
    const calm: { plies: number; gain: number; lost: Role[]; won: Role[] }[] = [];
    const captureOf = (uci: string | undefined) => {
        const raw = uci ? parseUci(uci) : undefined;
        if (!raw) return null;
        const move = normalizeMove(pos, raw);
        if (!("from" in move) || !pos.isLegal(move)) return null;
        const victim = pos.board.get(move.to);
        const enPassant = move.to === pos.epSquare && pos.board.pawn.has(move.from);
        const taken: Role | null =
            victim?.color === opposite(pos.turn) ? victim.role : enPassant ? "pawn" : null;
        return { move, taken };
    };
    for (let i = 0; i < Math.min(moves.length, HORIZON); i++) {
        const step = captureOf(moves[i]);
        if (!step || step.move.promotion) break;
        if (step.taken) (pos.turn === color ? won : lost).push(step.taken);
        pos.play(step.move);
        const next = captureOf(moves[i + 1]);
        // Where the line ends on a capture, the piece may still be taken back.
        const open = next
            ? next.taken !== null || !!next.move.promotion
            : step.taken !== null && [...pos.allDests().values()].some((d) => d.has(step.move.to));
        if (!open)
            calm.push({
                plies: i + 1,
                gain: (worth(won) - worth(lost)) * sign,
                lost: [...lost],
                won: [...won],
            });
    }
    const final = calm.at(-1)?.gain ?? 0;
    if (final < 1) return null;
    const settled = calm.findLastIndex((point) => point.gain < final) + 1;
    const point = calm.slice(settled).find((p) => p.gain === final)!;
    const left = (own: Role[], other: Role[]) =>
        ROLES.flatMap((role) =>
            Array<Role>(Math.max(0, quantity(own, role) - quantity(other, role))).fill(role),
        );
    return {
        lost: left(point.lost, point.won),
        won: left(point.won, point.lost),
        plies: point.plies,
    };
}

export type Reason =
    | { kind: "allowsMate" | "missesMate"; moves: number }
    | { kind: "loses" | "misses"; trade: Trade }
    | { kind: "other" };

/** Moves of a line shown when nothing concrete marks its end. */
const SHOWN = 5;

/**
 * Why the move played in the game was an error, with the line that shows it: the one that
 * punishes it, or the engine's own when the error was to miss something.
 */
export function whyWrong(
    report: Pick<GameReport, "analysis">,
    { fen, ply, uci }: Pick<Example, "fen" | "ply" | "uci">,
): { reason: Reason; missed: boolean; steps: Step[] } | null {
    const before: BestMoves | undefined = report.analysis[ply - 1]?.best[0];
    const reply: BestMoves | undefined = report.analysis[ply]?.best[0];
    const [pos] = positionFromFen(fen);
    if (!pos) return null;
    const color = pos.turn;
    const mate = (line: BestMoves | undefined) =>
        line?.score.value.type === "mate"
            ? line.score.value.value * (color === "white" ? 1 : -1)
            : 0;
    const punished = [uci, ...(reply?.uciMoves ?? [])];
    const best = before?.uciMoves ?? [];
    const answer = (reason: Reason, moves: string[], plies: number) => {
        const steps = lineSteps(fen, moves.slice(0, Math.min(plies, HORIZON)));
        return steps.length > 1 || (moves === best && steps.length)
            ? { reason, missed: moves === best, steps }
            : null;
    };
    const against = -mate(reply);
    if (against > 0 && mate(before) >= 0)
        return answer({ kind: "allowsMate", moves: against }, punished, against * 2 + 1);
    const lost = lineTrade(fen, punished, color, -1);
    const won = lineTrade(fen, best, color, 1);
    const missedMate = mate(before);
    if (missedMate > 0 && mate(reply) <= 0)
        return answer({ kind: "missesMate", moves: missedMate }, best, missedMate * 2 - 1);
    const net = (trade: Trade | null) =>
        trade ? Math.abs(worth(trade.won) - worth(trade.lost)) : 0;
    if (lost && net(lost) >= net(won))
        return answer({ kind: "loses", trade: lost }, punished, lost.plies);
    if (won) return answer({ kind: "misses", trade: won }, best, won.plies);
    return answer({ kind: "other" }, punished, SHOWN);
}

/** A move to find after the first one: the opponent's reply, then the player's answer. */
export interface FollowUp {
    reply: Step;
    best: string;
    own: Step;
}

/** Moves asked for after the first one. */
const MAX_FOLLOW_UPS = 2;

/**
 * The rest of the engine's line that is worth finding move by move. Only moves with a clear
 * purpose are asked for (a forced mate, winning a piece, promoting), since elsewhere another
 * move could be as good and the exercise would call it wrong.
 */
export function followUps(report: Pick<GameReport, "analysis">, { fen, ply }: Example): FollowUp[] {
    const line: BestMoves | undefined = report.analysis[ply - 1]?.best[0];
    if (!line) return [];
    const [pos] = positionFromFen(fen);
    const score = line.score.value;
    const mating = score.type === "mate" && score.value * (pos?.turn === "white" ? 1 : -1) > 0;
    const steps = lineSteps(fen, line.uciMoves.slice(0, 1 + MAX_FOLLOW_UPS * 2));
    const out: FollowUp[] = [];
    for (let i = 1; i + 1 < steps.length; i += 2) {
        const best = line.uciMoves[i + 1];
        if (!mating && best.length < 5 && !winsMaterial(steps[i].fen, best)) break;
        out.push({ reply: steps[i], best, own: steps[i + 1] });
    }
    return out;
}
