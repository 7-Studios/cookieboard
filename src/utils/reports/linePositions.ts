import { makeSquare, type SquareName } from "chessops";
import { makeFen } from "chessops/fen";
import { parseSan } from "chessops/san";
import { positionFromFen } from "@/utils/chessops";

/**
 * Positions after each move of a SAN line played from `fen`, for previews. Stops at
 * the first move that does not parse.
 */
export function linePositions(
    fen: string,
    sans: string[],
): { fen: string; from: SquareName; to: SquareName }[] {
    const [pos] = positionFromFen(fen);
    if (!pos) return [];
    const out: { fen: string; from: SquareName; to: SquareName }[] = [];
    for (const san of sans) {
        const move = parseSan(pos, san);
        if (!move || !("from" in move)) break;
        pos.play(move);
        out.push({
            fen: makeFen(pos.toSetup()),
            from: makeSquare(move.from),
            to: makeSquare(move.to),
        });
    }
    return out;
}
