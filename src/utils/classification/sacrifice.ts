import { type Color, type NormalMove, opposite, parseUci, type Role } from "chessops";
import type { Position } from "chessops/chess";
import { normalizeMove } from "chessops/chess";
import { positionFromFen } from "@/utils/chessops";

/** Piece values in pawns. */
export const PIECE_VALUE: Record<Role, number> = {
    pawn: 1,
    knight: 3,
    bishop: 3,
    rook: 5,
    queen: 9,
    king: 0,
};

/** Net material, in pawns, a move must leave on the board to be a sacrifice (exchange = 2). */
export const SACRIFICE_MIN = 2;

export function materialBalance(pos: Position, color: Color): number {
    let total = 0;
    for (const role of Object.keys(PIECE_VALUE) as Role[]) {
        total +=
            (pos.board.pieces(color, role).size() -
                pos.board.pieces(opposite(color), role).size()) *
            PIECE_VALUE[role];
    }
    return total;
}

function captures(pos: Position): { move: NormalMove; gain: number }[] {
    const enemy = pos.board[opposite(pos.turn)];
    const found: { move: NormalMove; gain: number }[] = [];
    for (const [from, dests] of pos.allDests()) {
        const role = pos.board.getRole(from);
        if (!role) continue;
        const targets =
            role === "pawn" && pos.epSquare !== undefined ? enemy.with(pos.epSquare) : enemy;
        for (const to of dests.intersect(targets)) {
            const promotes = role === "pawn" && (to < 8 || to >= 56);
            const target = pos.board.getRole(to) ?? "pawn";
            found.push({
                move: promotes ? { from, to, promotion: "queen" } : { from, to },
                // Biggest victim first, then cheapest attacker.
                gain: PIECE_VALUE[target] * 10 - PIECE_VALUE[role],
            });
        }
    }
    return found.sort((a, b) => b.gain - a.gain);
}

/** Material for the side to move once every worthwhile capture has been made. */
function settle(pos: Position, alpha: number, beta: number): number {
    let best = materialBalance(pos, pos.turn);
    if (best >= beta) return best;
    for (const { move } of captures(pos)) {
        const next = pos.clone();
        next.play(move);
        const score = -settle(next, -beta, -Math.max(alpha, best));
        if (score > best) best = score;
        if (best >= beta) break;
    }
    return best;
}

/**
 * The move really gives material up: once the captures it allows are played out, the
 * mover is at least SACRIFICE_MIN pawns below what is on the board now, and another
 * move would have kept it. So these are not sacrifices: a trade, skipping a free
 * capture, or a move made while a piece was lost anyway.
 */
export function isSacrifice(fen: string, uci: string): boolean {
    const [pos] = positionFromFen(fen);
    const parsed = parseUci(uci);
    if (!pos || !parsed) return false;
    const move = normalizeMove(pos, parsed);
    if (!("from" in move) || !pos.isLegal(move)) return false;
    const after = pos.clone();
    after.play(move);
    if (after.isEnd()) return false;

    const now = materialBalance(pos, pos.turn);
    const kept = -settle(after, -Infinity, Infinity);
    if (now - kept < SACRIFICE_MIN) return false;

    const needed = kept + SACRIFICE_MIN;
    for (const [from, dests] of pos.allDests()) {
        for (const to of dests) {
            if (from === move.from && to === move.to) continue;
            const promotes = pos.board.getRole(from) === "pawn" && (to < 8 || to >= 56);
            const other = pos.clone();
            other.play(promotes ? { from, to, promotion: "queen" } : { from, to });
            if (-settle(other, -needed, -needed + 1) >= needed) return true;
        }
    }
    return false;
}
