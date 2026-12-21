import { COLORS, SquareSet, type Color, type Piece, type Square, type Setup } from "chessops";
import { Castles } from "chessops/chess";
import { EMPTY_FEN, INITIAL_FEN, makeFen, parseFen } from "chessops/fen";

export interface PositionDraft {
    fen: string;
    past: string[];
    future: string[];
}

export function startDraft(fen: string, fresh: boolean): PositionDraft {
    return { fen: fresh && fen === INITIAL_FEN ? EMPTY_FEN : fen, past: [], future: [] };
}

export function updateDraft(draft: PositionDraft, next: string): PositionDraft {
    if (next === draft.fen) return draft;
    return { fen: next, past: [...draft.past.slice(-99), draft.fen], future: [] };
}

export function stepDraft(draft: PositionDraft, undo: boolean): PositionDraft {
    const from = undo ? draft.past : draft.future;
    const fen = from.at(-1);
    if (!fen) return draft;
    const to = [...(undo ? draft.future : draft.past), draft.fen];
    return { fen, past: undo ? from.slice(0, -1) : to, future: undo ? to : from.slice(0, -1) };
}

export function editorSquare(x: number, y: number, orientation: Color): Square | undefined {
    if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return undefined;
    const square = Math.floor(x * 8) + 8 * (7 - Math.floor(y * 8));
    return orientation === "white" ? square : 63 - square;
}

// Retain only previously granted rights. Placing a rook never grants castling.
export function editBoard(fen: string, board: string): string {
    const setup = parseFen(fen).unwrap();
    const parsed = parseFen(board.split(" ")[0]);
    if (parsed.isErr || board.split(" ")[0] === fen.split(" ")[0]) return fen;
    for (const color of COLORS) {
        if (setup.board.kingOf(color) !== parsed.value.board.kingOf(color)) {
            setup.castlingRights = setup.castlingRights.diff(SquareSet.backrank(color));
        }
    }
    setup.board = parsed.value.board;
    setup.castlingRights = Castles.fromSetup(setup).castlingRights;
    setup.epSquare = undefined;
    setup.halfmoves = 0;
    return makeFen(setup);
}

export function putPiece(fen: string, square: Square, piece: Piece | null) {
    const setup = parseFen(fen).unwrap();
    if (piece) {
        if (piece.role === "king") {
            const old = setup.board.kingOf(piece.color);
            if (old !== undefined) setup.board.take(old);
        }
        setup.board.set(square, piece);
    } else setup.board.take(square);
    return editBoard(fen, makeFen(setup));
}

export function castleRook(setup: Setup, color: Color, side: "a" | "h") {
    const base = color === "white" ? 0 : 56;
    const king = setup.board.kingOf(color);
    if (king !== base + 4) return undefined;
    const rook = base + (side === "a" ? 0 : 7);
    return setup.board.rook.has(rook) && setup.board[color].has(rook) ? rook : undefined;
}

export function changeTurn(fen: string, turn: Color) {
    const setup = parseFen(fen).unwrap();
    if (turn === setup.turn) return fen;
    return makeFen({ ...setup, turn, epSquare: undefined });
}

/** Match the recognizer's piece locations to the screenshot before assigning coordinates. */
export function imagePosition(
    placement: string,
    bottom: Color,
    turn: Color,
    detail: number[],
): string {
    const setup = parseFen(placement).unwrap();
    const alignment = [...setup.board].reduce(
        (score, [square]) => score + detail[square] - detail[63 - square],
        0,
    );
    // A symmetric layout has no clear evidence for rotating the model's FEN.
    const rotate = bottom === "white" ? alignment < -1 : alignment > 1;
    const fen = makeFen({ ...setup, turn });
    return rotate ? rotateImagePosition(fen) : fen;
}

export function rotateImagePosition(fen: string): string {
    const [placement] = fen.split(" ");
    const { turn } = parseFen(fen).unwrap();
    const reversed = Array.from(placement).reverse().join("");
    return makeFen({ ...parseFen(reversed).unwrap(), turn });
}
