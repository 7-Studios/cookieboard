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

test("the recorded resignation after Qxd8+ is not mate, even with Black in check", async () => {
    const { indexTerminations } = await import("@/utils/accounts/terminations");
    const reasons = indexTerminations(`[Event "Live Chess"]
[Site "Chess.com"]
[White "W"]
[Black "B"]
[Result "1-0"]
[UTCDate "2026.12.21"]
[UTCTime "06:05:53"]
[Termination "W won by resignation"]`);
    const [pos] = positionFromFen("3Q2k1/p4p1p/1p4p1/8/2Pn4/1P1P2P1/P2NrPKP/R7 b - - 0 22");
    expect(
        gameOutcomeBadges(pos!, {
            result: "1-0",
            termination: reasons.get("1-0|2026.12.21 06:05:53|W|B"),
        }),
    ).toEqual([
        { color: "white", kind: "winner", square: 14 },
        { color: "black", kind: "resignation", square: 62 },
    ]);
});

test.each(["white", "black"] as const)(
    "checkmate icon matches the %s king on both boards",
    async (color) => {
        const { createElement } = await import("react");
        const { renderToStaticMarkup } = await import("react-dom/server");
        const { GameOutcomeBadges, outcomeBadgeShape } =
            await import("@/components/boards/GameOutcomeBadges");
        const badge = { kind: "checkmate", color, square: 4 } as const;
        const symbol = `<path fill="${color === "white" ? "#fff" : "#000"}" fill-rule="evenodd"`;
        expect(outcomeBadgeShape(badge, false, false)).toContain(symbol);
        for (const orientation of ["white", "black"] as const) {
            const board = createElement(GameOutcomeBadges, {
                badges: [badge],
                orientation,
                describe: () => "Checkmate",
                positionKey: "mate",
            });
            expect(renderToStaticMarkup(board)).toContain(symbol);
        }
    },
);
