import { parseUci } from "chessops";
import { normalizeMove } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { commands } from "@/bindings";
import { positionFromFen } from "@/utils/chessops";
import type { StoredPositionAnalysis } from "./format";

const MAX_BOOK_SCAN = 40;
const MAX_CONSECUTIVE_MISSES = 4;

/**
 * Number of opening plies treated as "Book": the last ply whose position has a
 * named opening (scanning until a few misses in a row), extended up to the
 * move before the reference-database novelty when one was found.
 */
export async function computeBookPlies(
    initialFen: string,
    moves: string[],
    analysis: StoredPositionAnalysis[],
): Promise<number> {
    let book = 0;
    const [pos] = positionFromFen(initialFen);
    if (pos) {
        let misses = 0;
        for (let i = 0; i < Math.min(moves.length, MAX_BOOK_SCAN); i++) {
            const uci = parseUci(moves[i]);
            if (!uci) break;
            pos.play(normalizeMove(pos, uci));
            const res = await commands.getOpeningFromFen(makeFen(pos.toSetup()));
            if (res?.status === "ok" && res.data) {
                book = i + 1;
                misses = 0;
            } else if (++misses >= MAX_CONSECUTIVE_MISSES) {
                break;
            }
        }
    }
    const noveltyAt = analysis.findIndex((a) => a.novelty);
    if (noveltyAt > 0) {
        // analysis[k] is the position after k moves; move k left the database.
        book = Math.max(book, noveltyAt - 1);
    }
    return book;
}
