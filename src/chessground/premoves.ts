import { read, write } from "@lichess-org/chessground/fen";
import type { Color, Key, Pieces, Role, SquareClasses } from "@lichess-org/chessground/types";

export type Premove = { from: Key; to: Key; promotion?: Role };

// Speculative moves may depend on an opponent moving a blocker or offering a
// capture. Only the real position's legal destinations authorize execution.
export function projectPremoves(
    fen: string,
    color: Color,
    moves: readonly Premove[],
    classes?: SquareClasses,
) {
    const pieces = read(fen);
    const custom = new Map(classes);
    for (const { from, to, promotion } of moves) {
        const piece = pieces.get(from);
        if (piece?.color !== color) break;
        const castle = castleSquares(pieces, from, to);
        const dest = castle?.king ?? to;
        pieces.delete(from);
        if (castle) {
            pieces.delete(castle.rook);
            pieces.set(castle.landing, { color, role: "rook" });
        }
        pieces.set(dest, promotion ? { color, role: promotion } : piece);
        custom.set(from, "current-premove");
        custom.set(dest, "current-premove");
    }
    return { fen: write(pieces), custom };
}

function castleSquares(pieces: Pieces, from: Key, to: Key) {
    const king = pieces.get(from);
    if (
        king?.role !== "king" ||
        from[1] !== to[1] ||
        from[0] !== "e" ||
        from[1] !== (king.color === "white" ? "1" : "8") ||
        !"acgh".includes(to[0])
    )
        return;
    const short = "gh".includes(to[0]);
    const rook = ((short ? "h" : "a") + from[1]) as Key;
    const piece = pieces.get(rook);
    if (piece?.role !== "rook" || piece.color !== king.color) return;
    return {
        rook,
        king: ((short ? "g" : "c") + from[1]) as Key,
        landing: ((short ? "f" : "d") + from[1]) as Key,
    };
}
