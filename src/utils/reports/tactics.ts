import { makeSquare, parseUci, type Role, type Square, type SquareName } from "chessops";
import { attacks, between } from "chessops/attacks";
import { castlingSide, normalizeMove } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { positionFromFen } from "@/utils/chessops";
import type { ClassifiedMove } from "@/utils/classification/types";

type Target = { square: SquareName; role: Role };
export interface Tactic {
    kind: "fork" | "pin";
    fen: string;
    from: SquareName;
    to: SquareName;
    targets: [Target, Target];
}

const value = { king: 100, queen: 9, rook: 5, bishop: 3, knight: 3, pawn: 1 };

// Rebuild the engine's alternative from the position before the actual move.
// The returned FEN is for display only and never becomes a game tree node.
export function missedTactic(
    move: Pick<
        ClassifiedMove,
        "fenBefore" | "bestUci" | "bestSan" | "classification" | "uci" | "san"
    >,
): Tactic | null {
    if (
        !move.classification ||
        !["miss", "mistake", "blunder", "inaccuracy"].includes(move.classification) ||
        !move.bestUci ||
        move.bestUci === move.uci ||
        !move.bestSan ||
        move.bestSan === move.san
    )
        return null;
    return tacticAfter(move.fenBefore, move.bestUci);
}

export function tacticAfter(fen: string, uci: string): Tactic | null {
    const [pos] = positionFromFen(fen);
    const raw = parseUci(uci);
    if (!pos || !raw) return null;
    const alternative = normalizeMove(pos, raw);
    if (!("from" in alternative) || !pos.isLegal(alternative) || castlingSide(pos, alternative))
        return null;
    const { from, to } = alternative;
    pos.play(alternative);
    const board = pos.board;
    const piece = board.get(to);
    if (!piece || pos.isEnd()) return null;
    const target = (square: Square): Target => ({
        square: makeSquare(square),
        role: board.get(square)!.role,
    });
    const tactic = (kind: Tactic["kind"], a: Square, b: Square): Tactic => ({
        kind,
        from: makeSquare(from),
        to: makeSquare(to),
        fen: makeFen(pos.toSetup()),
        targets: [target(a), target(b)],
    });
    const enemy = board[pos.turn];
    const hit = attacks(piece, to, board.occupied).intersect(enemy);
    let relative: Tactic | null = null;
    if (piece.role === "bishop" || piece.role === "rook" || piece.role === "queen") {
        for (const front of hit) {
            // Remove just the first blocker. Only a newly exposed enemy behind it
            // can be the anchor; another intervening piece breaks the pin.
            const behind = attacks(piece, to, board.occupied.without(front))
                .intersect(enemy)
                .diff(hit);
            for (const back of behind) {
                if (!between(to, back).has(front)) continue;
                const anchor = board.get(back)!.role;
                if (anchor === "king") return tactic("pin", front, back);
                // A relative pin is not a useful threat if the front piece
                // can simply take the attacker along the same line.
                if (
                    !pos.dests(front).has(to) &&
                    value[anchor] > Math.max(value[board.get(front)!.role], value[piece.role])
                )
                    relative = tactic("pin", front, back);
            }
        }
    }
    const targets = [...hit.diff(board.pawn)].sort(
        (a, b) => value[board.get(b)!.role] - value[board.get(a)!.role],
    );
    if (targets.length >= 2) return tactic("fork", targets[0], targets[1]);
    return relative;
}
