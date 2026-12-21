import { INITIAL_FEN } from "chessops/fen";
import { expect, test } from "vitest";
import { positionFromFen } from "@/utils/chessops";
import { gameOutcomeBadges } from "@/utils/gameOutcome";

test("mate marks the actual winner and the mated king even without a recorded result", () => {
    const [pos] = positionFromFen("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3");
    expect(gameOutcomeBadges(pos!, { result: "1-0", termination: "resignation" })).toEqual([
        { color: "black", kind: "winner", square: 60 },
        { color: "white", kind: "checkmate", square: 4 },
    ]);
});

test("decisive records distinguish resignation, time and unknown reasons", () => {
    const [pos] = positionFromFen(INITIAL_FEN);
    expect(gameOutcomeBadges(pos!)).toEqual([]);
    expect(
        gameOutcomeBadges(pos!, { result: "1-0", termination: "White won by resignation" })[1]
            ?.kind,
    ).toBe("resignation");
    expect(
        gameOutcomeBadges(pos!, { result: "0-1", termination: "Black won on time" })[1]?.kind,
    ).toBe("timeout");
    expect(gameOutcomeBadges(pos!, { result: "0-1", termination: "Normal" })[1]?.kind).toBe("loss");
    expect(gameOutcomeBadges(pos!, { result: "1/2-1/2" }).map(({ kind }) => kind)).toEqual([
        "draw",
        "draw",
    ]);
});
