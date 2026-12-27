import { opposite, parseUci, type Color, type Role } from "chessops";
import { type Chess, castlingSide, normalizeMove } from "chessops/chess";
import { makeFen } from "chessops/fen";
import type { BestMoves } from "@/bindings";
import { lineTrade } from "@/utils/accounts/practiceLines";
import { positionFromFen } from "@/utils/chessops";
import { tacticAfter } from "@/utils/reports/tactics";
import { pieceValue, winsMaterial } from "@/utils/reports/themes";

/** What the first hint says. Each one is checked on the board, never guessed. */
export const HINTS = [
    "Only",
    "MateNext",
    "Mate",
    "Defend",
    "Check",
    "HangingPiece",
    "Material",
    "CheckThreat",
    "Fork",
    "Pin",
    "MateThreat",
    "QueenThreat",
    "PieceThreat",
    "Promote",
    "InCheck",
    "KingSafety",
    "Develop",
    "Simplify",
    "Trade",
    "Pawn",
    "King",
    "Improve",
] as const;
export type Hint = (typeof HINTS)[number];

/** Every legal move of the side to move, as from and to squares. */
function* legalMoves(pos: Chess) {
    for (const [from, dests] of pos.allDests()) for (const to of dests) yield { from, to };
}

const count = (pos: Chess) => [...legalMoves(pos)].length;
const toUci = (from: number, to: number) =>
    [from, to]
        .map((sq) => String.fromCharCode(97 + (sq & 7)) + String.fromCharCode(49 + (sq >> 3)))
        .join("");

/** What the opponent could do if the player passed: a mate, or pieces that would be lost. */
function threats(pos: Chess): { mate: boolean; squares: Set<number> } {
    const squares = new Set<number>();
    const passed = positionFromFen(
        makeFen({ ...pos.toSetup(), turn: opposite(pos.turn), epSquare: undefined }),
    )[0];
    if (!passed) return { mate: false, squares };
    const fen = makeFen(passed.toSetup());
    let mate = false;
    for (const { from, to } of legalMoves(passed)) {
        const next = passed.clone();
        const pawn = next.board.pawn.has(from) && (to < 8 || to >= 56);
        next.play({ from, to, promotion: pawn ? "queen" : undefined });
        if (next.isCheckmate()) mate = true;
        if (pos.board.get(to)?.color === pos.turn && winsMaterial(fen, toUci(from, to)))
            squares.add(to);
    }
    return { mate, squares };
}

/**
 * The idea behind the engine's line, without its move. With no concrete reason to point at,
 * a simpler hint that is still true.
 */
export function strategicHint(fen: string, line: Pick<BestMoves, "uciMoves" | "score">): Hint {
    const [pos] = positionFromFen(fen);
    const uci = line.uciMoves[0];
    const raw = uci ? parseUci(uci) : undefined;
    if (!pos || !raw) return "Improve";
    const move = normalizeMove(pos, raw);
    if (!("from" in move) || !pos.isLegal(move)) return "Improve";
    if (count(pos) === 1) return "Only";
    const color: Color = pos.turn;
    const sign = color === "white" ? 1 : -1;
    const score = line.score.value;
    if (score.type === "mate") {
        if (score.value * sign === 1) return "MateNext";
        return score.value * sign > 0 ? "Mate" : "Defend";
    }

    const role = pos.board.get(move.from)!.role;
    const castles = castlingSide(pos, move) !== undefined;
    const victim: Role | undefined = castles
        ? undefined
        : (pos.board.get(move.to)?.role ??
          (role === "pawn" && move.to === pos.epSquare ? "pawn" : undefined));
    const after = pos.clone();
    after.play(move);
    const check = after.isCheck();
    const recaptured = [...after.allDests().values()].some((dests) => dests.has(move.to));

    if (move.promotion) return "Promote";
    if (victim && pieceValue[victim] >= 3 && !recaptured) return "HangingPiece";
    const trade = lineTrade(fen, line.uciMoves, color, 1);
    const tactic = tacticAfter(fen, uci);
    if (tactic?.kind === "fork") return check ? "CheckThreat" : "Fork";
    if (trade) return "Material";
    if (pos.isCheck()) return "InCheck";
    if (tactic?.kind === "pin" && tactic.targets[1].role === "king") return "Pin";

    const danger = threats(pos);
    if (danger.mate) return "MateThreat";
    // Only when the engine's move is about that piece: it leaves, or is no longer lost.
    if (danger.squares.size) {
        const left = threats(
            positionFromFen(makeFen({ ...after.toSetup(), turn: color, epSquare: undefined }))[0] ??
                pos,
        ).squares;
        const saved = [...danger.squares].filter((sq) => sq === move.from || !left.has(sq));
        if (saved.some((sq) => pos.board.get(sq)?.role === "queen")) return "QueenThreat";
        if (saved.length) return "PieceThreat";
    }
    if (castles) return "KingSafety";
    if (check) return "Check";
    if (victim && pieceValue[victim] === pieceValue[role])
        return score.value * sign >= 200 ? "Simplify" : "Trade";
    const home = color === "white" ? move.from < 8 : move.from >= 56;
    if ((role === "knight" || role === "bishop") && home && pos.fullmoves <= 15) return "Develop";
    if (role === "pawn") return "Pawn";
    if (role === "king") return "King";
    return "Improve";
}
