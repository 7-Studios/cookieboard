import { expect, test } from "vitest";
import { EMPTY_FEN, INITIAL_FEN, parseFen } from "chessops/fen";
import { positionFromFen } from "@/utils/chessops";
import {
    castleRook,
    changeTurn,
    editorSquare,
    imagePosition,
    putPiece,
    rotateImagePosition,
    startDraft,
    stepDraft,
    updateDraft,
} from "@/utils/positionEditor";

test("only a fresh analysis starts empty, existing setups are kept", () => {
    expect(startDraft(INITIAL_FEN, true).fen).toBe(EMPTY_FEN);
    expect(startDraft(INITIAL_FEN, false).fen).toBe(INITIAL_FEN);
    const fen = "4k3/8/8/8/8/8/8/4K3 b - - 0 1";
    expect(startDraft(fen, true).fen).toBe(fen);
});

test("both orientations support a1, replacement and erasing one square", () => {
    expect(editorSquare(0.01, 0.99, "white")).toBe(0);
    expect(editorSquare(0.99, 0.01, "black")).toBe(0);
    expect(editorSquare(1, 0.1, "black")).toBeUndefined();
    const pawn = { color: "white", role: "pawn" } as const;
    const fen = putPiece(putPiece(EMPTY_FEN, 8, pawn), 9, pawn);
    const placed = putPiece(putPiece(fen, 0, { color: "white", role: "rook" }), 0, {
        color: "black",
        role: "queen",
    });
    expect(parseFen(placed).unwrap().board.get(0)?.role).toBe("queen");
    expect(putPiece(placed, 0, null)).toBe(fen);
});

test("a king relocates, revoked castling does not return with the rook", () => {
    const moved = putPiece(INITIAL_FEN, 3, { color: "white", role: "king" });
    expect(parseFen(moved).unwrap().board.kingOf("white")).toBe(3);
    expect(moved.split(" ")[2]).toBe("kq");
    const noRook = putPiece(INITIAL_FEN, 0, null);
    expect(castleRook(parseFen(noRook).unwrap(), "white", "a")).toBeUndefined();
    const restored = putPiece(noRook, 0, { color: "white", role: "rook" });
    expect(castleRook(parseFen(restored).unwrap(), "white", "a")).toBe(0);
    expect(restored.split(" ")[2]).toBe("Kkq");
});

test("turn changes clear en passant and invalid drafts remain editable", () => {
    const fen = "4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 2";
    expect(changeTurn(fen, "black")).toContain(" b - - ");
    const one = putPiece(EMPTY_FEN, 4, { role: "king", color: "white" });
    expect(positionFromFen(one)[0]).toBeNull();
    const valid = putPiece(one, 60, { role: "king", color: "black" });
    expect(positionFromFen(valid)[0]).not.toBeNull();
    const draft = updateDraft(startDraft(one, false), valid);
    const previous = stepDraft(draft, true);
    expect(previous.fen).toBe(one);
    expect(stepDraft(previous, false).fen).toBe(valid);
    expect(updateDraft(previous, EMPTY_FEN).future).toEqual([]);
});

test("image positions keep the selected turn and correct for a black-side screenshot", () => {
    const placement = "4k3/8/8/8/8/8/p7/4K3";
    const rotated = "3K4/7p/8/8/8/8/8/3k4";
    const expected = `${placement} b - - 0 1`;
    const detail = (squares: number[]) =>
        Array.from({ length: 64 }, (_, square) => (squares.includes(square) ? 10 : 0));
    const whiteBottom = detail([4, 8, 60]);
    const blackBottom = detail([3, 55, 59]);
    expect(imagePosition(placement, "white", "black", whiteBottom)).toBe(expected);
    expect(imagePosition(rotated, "white", "black", whiteBottom)).toBe(expected);
    expect(imagePosition(placement, "black", "black", blackBottom)).toBe(expected);
    expect(imagePosition(rotated, "black", "black", blackBottom)).toBe(expected);
    expect(rotateImagePosition(expected)).toBe(`${rotated} b - - 0 1`);
    const original = startDraft(INITIAL_FEN, false);
    expect(stepDraft(updateDraft(original, expected), true).fen).toBe(INITIAL_FEN);
});
