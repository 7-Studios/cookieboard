import { parseUci, type Role, type Square } from "chessops";
import { normalizeMove, type Chess } from "chessops/chess";
import { positionFromFen } from "@/utils/chessops";
import type { ClassifiedMove } from "@/utils/classification/types";
import type { BestMoves } from "@/bindings";
import { missedTactic, tacticAfter } from "./tactics";

/**
 * What went wrong in an error, from the two searches around it, in priority
 * order. "other" covers positional and long-term errors.
 */
export const THEMES = [
    "allowedMate",
    "missedMate",
    "hanging",
    "allowedFork",
    "missedFork",
    "missedPin",
    "missedMaterial",
    "badTrade",
    "other",
] as const;
export type Theme = (typeof THEMES)[number];

/** Usual piece values, to compare material. */
export const pieceValue: Record<Role, number> = {
    king: 0,
    queen: 9,
    rook: 5,
    bishop: 3,
    knight: 3,
    pawn: 1,
};

function play(fen: string, uci: string | undefined) {
    if (!uci) return null;
    const [pos] = positionFromFen(fen);
    const raw = parseUci(uci);
    if (!pos || !raw) return null;
    const move = normalizeMove(pos, raw);
    if (!("from" in move) || !pos.isLegal(move)) return null;
    const mover = pos.board.get(move.from);
    const victim = pos.board.get(move.to);
    const capture = victim && victim.color !== pos.turn ? victim.role : null;
    return { pos, move, mover: mover?.role ?? null, capture };
}

/** Whether the side to move in `pos` can take back on `square`. */
function canRecapture(pos: Chess, square: Square) {
    for (const [, dests] of pos.allDests()) if (dests.has(square)) return true;
    return false;
}

/** A capture that wins material: an undefended piece, or one worth more than the capturer. */
export function winsMaterial(fen: string, uci: string | undefined) {
    const p = play(fen, uci);
    if (!p?.capture || !p.mover || pieceValue[p.capture] < 3) return false;
    const gain = pieceValue[p.capture];
    p.pos.play(p.move);
    return !canRecapture(p.pos, p.move.to) || gain > pieceValue[p.mover];
}

type Move = Pick<
    ClassifiedMove,
    "fenBefore" | "fenAfter" | "uci" | "san" | "bestUci" | "bestSan" | "classification" | "color"
> & { scoreAfter: ClassifiedMove["scoreAfter"] };

/**
 * `before` is the engine's best line in the position before the move, `reply`
 * its best line after it (the opponent's answer).
 */
export function errorTheme(move: Move, before?: BestMoves, reply?: BestMoves): Theme {
    const sign = move.color === "white" ? 1 : -1;
    const after = move.scoreAfter;
    const prior = before?.score.value;
    if (
        after?.type === "mate" &&
        after.value * sign < 0 &&
        !(prior?.type === "mate" && prior.value * sign < 0)
    )
        return "allowedMate";
    if (
        prior?.type === "mate" &&
        prior.value * sign > 0 &&
        !(after?.type === "mate" && after.value * sign > 0)
    )
        return "missedMate";
    const answer = reply?.uciMoves[0];
    if (winsMaterial(move.fenAfter, answer)) {
        const own = play(move.fenBefore, move.uci);
        // Taking first and losing the piece back with interest is a bad trade, not a hanging piece.
        const target = answer ? parseUci(answer) : undefined;
        if (own?.capture && target && "to" in target && target.to === own.move.to)
            return "badTrade";
        return "hanging";
    }
    if (answer && tacticAfter(move.fenAfter, answer)?.kind === "fork") return "allowedFork";
    const missed = missedTactic(move);
    if (missed?.kind === "fork") return "missedFork";
    if (missed?.kind === "pin") return "missedPin";
    if (move.bestUci !== move.uci && winsMaterial(move.fenBefore, move.bestUci ?? undefined))
        return "missedMaterial";
    const own = play(move.fenBefore, move.uci);
    if (own?.capture && answer) {
        const target = parseUci(answer);
        if (target && "to" in target && target.to === own.move.to) return "badTrade";
    }
    return "other";
}
