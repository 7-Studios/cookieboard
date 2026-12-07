import { Chess } from "chessops/chess";
import { makeFen, parseFen } from "chessops/fen";
import { Board } from "chessops/board";
import { defaultSetup, type Role } from "chessops";
import type { Engine, LocalEngine } from "./engines";

/** Endgame drills of the Train section. The user always has the extra piece (White). */
export type DrillId = "kqk" | "krk";

export type Drill = {
    id: DrillId;
    piece: Extract<Role, "queen" | "rook">;
    positions: string[];
};

/**
 * Hand-picked starts, White to move. Number 15 of each list is short but hides
 * a stalemate trap (e.g. K+R: Rh2?? with the king on a1).
 */
const KQK_POSITIONS = [
    "8/8/8/4k3/8/8/8/KQ6 w - - 0 1",
    "8/8/3k4/8/8/8/8/4K2Q w - - 0 1",
    "8/8/8/2k5/8/8/8/Q3K3 w - - 0 1",
    "4k3/8/8/8/8/8/8/3QK3 w - - 0 1",
    "Q7/8/8/8/8/8/1k6/7K w - - 0 1",
    "8/8/8/8/4k3/8/8/K5Q1 w - - 0 1",
    "8/8/8/2k5/8/8/8/6KQ w - - 0 1",
    "8/5k2/8/8/8/8/8/Q6K w - - 0 1",
    "8/8/8/8/8/5k2/8/Q3K3 w - - 0 1",
    "3k4/8/8/8/8/8/8/2K4Q w - - 0 1",
    "8/8/4k3/8/8/8/8/K6Q w - - 0 1",
    "8/1k6/8/8/8/8/8/6QK w - - 0 1",
    "7Q/8/8/8/2k5/8/8/7K w - - 0 1",
    "8/8/8/6k1/8/8/8/1Q2K3 w - - 0 1",
    "8/8/8/8/8/8/8/k1K4Q w - - 0 1",
    "8/8/8/8/8/2k5/8/4K2Q w - - 0 1",
    "8/8/8/8/8/8/k7/2Q1K3 w - - 0 1",
    "4k3/8/8/8/8/8/Q7/4K3 w - - 0 1",
    "8/8/2k5/8/8/8/8/5KQ1 w - - 0 1",
    "8/8/8/8/5k2/8/8/Q6K w - - 0 1",
];

const KRK_POSITIONS = [
    "8/8/8/4k3/8/8/8/R3K3 w - - 0 1",
    "8/8/3k4/8/8/8/8/4K2R w - - 0 1",
    "4k3/8/8/8/8/8/8/R3K3 w - - 0 1",
    "8/8/8/8/3k4/8/8/K6R w - - 0 1",
    "8/8/8/2k5/8/8/8/6RK w - - 0 1",
    "R7/8/8/8/4k3/8/8/7K w - - 0 1",
    "8/5k2/8/8/8/8/8/R6K w - - 0 1",
    "8/1k6/8/8/8/8/8/6RK w - - 0 1",
    "8/8/4k3/8/8/8/8/K6R w - - 0 1",
    "7R/8/8/8/2k5/8/8/7K w - - 0 1",
    "8/8/8/8/8/5k2/8/R3K3 w - - 0 1",
    "8/8/8/6k1/8/8/8/1R2K3 w - - 0 1",
    "3k4/8/8/8/8/8/8/2K4R w - - 0 1",
    "8/8/8/3k4/8/8/8/K1R5 w - - 0 1",
    "8/8/8/8/8/8/8/k1K4R w - - 0 1",
    "8/8/8/8/8/2k5/8/4K2R w - - 0 1",
    "8/8/8/8/8/8/k7/2R1K3 w - - 0 1",
    "4k3/8/8/8/8/8/R7/4K3 w - - 0 1",
    "8/8/2k5/8/8/8/8/5KR1 w - - 0 1",
    "8/8/8/8/5k2/8/8/R6K w - - 0 1",
];

export const DRILLS: Record<DrillId, Drill> = {
    kqk: { id: "kqk", piece: "queen", positions: KQK_POSITIONS },
    krk: { id: "krk", piece: "rook", positions: KRK_POSITIONS },
};

/** A legal start for training: White to move, the game not already over. */
export function isPlayableStart(fen: string): boolean {
    const setup = parseFen(fen);
    if (setup.isErr) return false;
    const pos = Chess.fromSetup(setup.value);
    if (pos.isErr) return false;
    return pos.value.turn === "white" && !pos.value.isEnd();
}

/**
 * A random start of the drill: kings apart, White to move, nothing already
 * over. Positions where the lone king is in check are illegal with White to
 * move, so Chess.fromSetup rejects them.
 */
export function randomPosition(drill: DrillId, random: () => number = Math.random): string {
    const piece = DRILLS[drill].piece;
    for (let attempt = 0; attempt < 1000; attempt++) {
        const squares = new Set<number>();
        while (squares.size < 3) squares.add(Math.floor(random() * 64));
        const [wk, bk, wp] = [...squares];
        const board = Board.empty();
        board.set(wk, { role: "king", color: "white" });
        board.set(bk, { role: "king", color: "black" });
        board.set(wp, { role: piece, color: "white" });
        const setup = { ...defaultSetup(), board, turn: "white" as const };
        const pos = Chess.fromSetup(setup);
        if (pos.isErr || pos.value.isEnd()) continue;
        // Keep the lone king off the edge at the start: those are too short.
        const file = bk % 8;
        const rank = Math.floor(bk / 8);
        if (file === 0 || file === 7 || rank === 0 || rank === 7) continue;
        return makeFen(pos.value.toSetup());
    }
    return DRILLS[drill].positions[0];
}

export type TrainOutcome = "checkmate" | "stalemate" | "insufficient" | "fifty" | "repetition";

/** How the line of FENs (start first) ended, or null while it is still going. */
export function getTrainOutcome(fens: string[]): TrainOutcome | null {
    const last = fens[fens.length - 1];
    if (!last) return null;
    const setup = parseFen(last);
    if (setup.isErr) return null;
    const pos = Chess.fromSetup(setup.value);
    if (pos.isErr) return null;
    const p = pos.value;
    if (p.isCheckmate()) return "checkmate";
    if (p.isStalemate()) return "stalemate";
    if (p.isInsufficientMaterial()) return "insufficient";
    if (p.halfmoves >= 100) return "fifty";
    const key = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
    const lastKey = key(last);
    if (fens.filter((f) => key(f) === lastKey).length >= 3) return "repetition";
    return null;
}

/** Stockfish when it is installed, otherwise the first local engine. */
export function pickTrainEngine(engines: Engine[] | undefined | null): LocalEngine | null {
    const local = (engines ?? []).filter((e): e is LocalEngine => e.type === "local");
    return local.find((e) => /stockfish/i.test(e.name)) ?? local[0] ?? null;
}
