import { Chess } from "chessops";
import { parseFen } from "chessops/fen";
import { expect, test } from "vitest";
import { getGamePhases } from "@/utils/phase";

const board = (fen: string) => Chess.fromSetup(parseFen(fen).unwrap()).unwrap();

test("queen, rook and knight per side are still middlegame through Qxd8+", () => {
    const phases = getGamePhases([
        board("3qr1k1/p4p1p/1p4p1/5n2/2P5/1P1P1QP1/P2N1PKP/R7 b - - 0 20"),
        board("3q2k1/p4p1p/1p4p1/3Q4/2Pn4/1P1P2P1/P2NrPKP/R7 w - - 3 22"),
    ]);
    expect(phases).toEqual({ middlegamePly: 0, endgamePly: null });
});

test("queen endings and rook endings can start on the first move", () => {
    for (const fen of [
        "6k1/5p1p/8/1q6/8/3Q4/5P1P/6K1 w - - 0 1",
        "r5k1/5p1p/8/8/8/8/5P1P/R5K1 w - - 0 1",
    ]) {
        expect(getGamePhases([board(fen)]).endgamePly).toBe(0);
    }
});
