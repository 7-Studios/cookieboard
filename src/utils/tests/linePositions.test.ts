import { expect, test } from "vitest";
import { linePositions } from "@/utils/reports/linePositions";

test("each hovered move shows the position after the whole line up to it", () => {
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const positions = linePositions(start, ["e4", "e5", "Nf3", "bad", "Nc6"]);
    expect(positions).toHaveLength(3);
    expect(positions[2]).toEqual({
        fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
        from: "g1",
        to: "f3",
    });
});
