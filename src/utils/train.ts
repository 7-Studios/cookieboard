import { Chess } from "chessops/chess";
import { makeFen, parseFen } from "chessops/fen";
import { Board } from "chessops/board";
import { defaultSetup, SquareSet } from "chessops";
import type { Engine, LocalEngine } from "./engines";
import type { MatePiece } from "./mateTable";

/** Endgame drills of the Train section. The user always has the extra pieces (White). */
export type DrillId = "kqk" | "krk" | "krrk" | "kbbk" | "kbnk";

export type Drill = {
    id: DrillId;
    pieces: MatePiece[];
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

/** The lists below go from the shortest mate to the longest (see mateTable.ts). */
const KRRK_POSITIONS = [
    "8/8/2k5/8/8/8/2K5/R5R1 w - - 0 1",
    "8/8/1k6/8/8/2R1R3/8/5K2 w - - 0 1",
    "8/8/8/8/6k1/R7/K7/5R2 w - - 0 1",
    "8/8/5k2/8/8/8/3R4/2R4K w - - 0 1",
    "8/8/8/4k3/8/1R6/8/2R1K3 w - - 0 1",
    "8/8/1k6/8/8/3R3R/7K/8 w - - 0 1",
    "8/8/5k2/8/8/8/1K4R1/1R6 w - - 0 1",
    "8/8/8/5k2/8/6R1/1K6/4R3 w - - 0 1",
    "8/8/6k1/8/8/2R1R3/8/3K4 w - - 0 1",
    "8/8/8/8/1k6/8/3KR1R1/8 w - - 0 1",
    "8/8/4k3/8/8/6R1/8/2RK4 w - - 0 1",
    "8/8/8/8/3k4/6R1/1K4R1/8 w - - 0 1",
    "8/8/8/3k4/8/5R2/8/1RK5 w - - 0 1",
    "8/8/8/8/2k5/R7/R7/5K2 w - - 0 1",
    "8/8/8/8/3k4/8/2R1R2K/8 w - - 0 1",
    "8/8/8/8/2k5/R7/7R/K7 w - - 0 1",
    "8/8/3k4/8/8/8/6K1/4R2R w - - 0 1",
    "8/8/8/4k3/8/R4R2/8/6K1 w - - 0 1",
    "8/8/8/4k3/8/8/5R1R/6K1 w - - 0 1",
    "8/8/8/3k4/8/R7/8/1R5K w - - 0 1",
];

const KBBK_POSITIONS = [
    "4B3/8/8/8/8/4K3/5B1k/8 w - - 0 1",
    "8/8/8/3K4/3B4/k7/2B5/8 w - - 0 1",
    "8/8/8/B4B2/8/8/7k/3K4 w - - 0 1",
    "8/8/4B3/8/k7/4B3/2K5/8 w - - 0 1",
    "8/8/6B1/4B3/8/8/5K2/3k4 w - - 0 1",
    "8/5K2/k4B2/8/8/7B/8/8 w - - 0 1",
    "8/8/2K1BB2/8/8/8/8/7k w - - 0 1",
    "3kB3/8/8/8/2K5/2B5/8/8 w - - 0 1",
    "8/5B2/8/8/2K5/8/8/3kB3 w - - 0 1",
    "k7/8/8/8/8/8/2B5/4BK2 w - - 0 1",
    "8/8/k7/8/8/2B5/BK6/8 w - - 0 1",
    "4k3/8/8/8/8/8/7K/4BB2 w - - 0 1",
    "8/8/8/8/8/4kB2/1B6/5K2 w - - 0 1",
    "8/8/8/4k3/8/1B6/8/2B1K3 w - - 0 1",
    "6k1/8/8/8/8/8/5BB1/K7 w - - 0 1",
    "8/8/8/3k4/8/8/8/1KB2B2 w - - 0 1",
    "8/8/8/8/4k3/8/B2B4/K7 w - - 0 1",
    "4B3/8/8/8/5k1B/8/8/K7 w - - 0 1",
    "8/8/8/8/B1k5/8/8/2B4K w - - 0 1",
    "8/8/8/1B4B1/1k6/8/8/K7 w - - 0 1",
];

/** The last one is a longest win of this ending: mate in 33. */
const KBNK_POSITIONS = [
    "8/8/8/8/KB4N1/8/8/k7 w - - 0 1",
    "8/8/8/8/7K/6N1/4B3/6k1 w - - 0 1",
    "8/k2N4/8/4K3/B7/8/8/8 w - - 0 1",
    "6k1/8/1B6/6K1/8/8/3N4/8 w - - 0 1",
    "8/8/5N2/8/K6B/8/8/1k6 w - - 0 1",
    "8/8/8/8/1N5K/8/8/1B4k1 w - - 0 1",
    "6B1/8/7K/8/8/8/8/N3k3 w - - 0 1",
    "8/8/8/3B4/3K2k1/5N2/8/8 w - - 0 1",
    "8/8/8/8/8/k4KB1/6N1/8 w - - 0 1",
    "2k5/8/8/8/8/5K2/8/1N3B2 w - - 0 1",
    "k7/8/8/8/8/7K/4N3/1B6 w - - 0 1",
    "8/8/8/8/8/8/N7/4K1Bk w - - 0 1",
    "8/8/8/8/8/3K4/1B3k2/N7 w - - 0 1",
    "8/8/1k6/8/8/3N4/8/3B1K2 w - - 0 1",
    "k7/8/8/8/8/8/1B3KN1/8 w - - 0 1",
    "4k3/8/8/8/8/8/N3B3/1K6 w - - 0 1",
    "8/4k3/8/8/8/5B2/2N5/4K3 w - - 0 1",
    "8/8/2B5/8/1N6/1k6/8/K7 w - - 0 1",
    "8/5N2/8/8/8/6k1/8/5B1K w - - 0 1",
    "8/7N/8/8/8/4k3/4B3/7K w - - 0 1",
];

export const DRILLS: Record<DrillId, Drill> = {
    kqk: { id: "kqk", pieces: ["queen"], positions: KQK_POSITIONS },
    krk: { id: "krk", pieces: ["rook"], positions: KRK_POSITIONS },
    krrk: { id: "krrk", pieces: ["rook", "rook"], positions: KRRK_POSITIONS },
    kbbk: { id: "kbbk", pieces: ["bishop", "bishop"], positions: KBBK_POSITIONS },
    kbnk: { id: "kbnk", pieces: ["bishop", "knight"], positions: KBNK_POSITIONS },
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
 * move, so Chess.fromSetup rejects them. `wins` leaves out the starts White
 * cannot win: a piece that falls at once, or two bishops of the same colour.
 */
export function randomPosition(
    drill: DrillId,
    wins: (fen: string) => boolean,
    random: () => number = Math.random,
): string {
    const { pieces } = DRILLS[drill];
    for (let attempt = 0; attempt < 1000; attempt++) {
        const squares = new Set<number>();
        while (squares.size < pieces.length + 2) squares.add(Math.floor(random() * 64));
        const [wk, bk, ...others] = [...squares];
        const board = Board.empty();
        board.set(wk, { role: "king", color: "white" });
        board.set(bk, { role: "king", color: "black" });
        others.forEach((s, i) => board.set(s, { role: pieces[i], color: "white" }));
        const setup = {
            ...defaultSetup(),
            board,
            turn: "white" as const,
            // A king on e1 and a rook in the corner never castle here.
            castlingRights: SquareSet.empty(),
        };
        const pos = Chess.fromSetup(setup);
        if (pos.isErr || pos.value.isEnd()) continue;
        // Keep the lone king off the edge at the start: those are too short.
        const file = bk % 8;
        const rank = Math.floor(bk / 8);
        if (file === 0 || file === 7 || rank === 0 || rank === 7) continue;
        const fen = makeFen(pos.value.toSetup());
        if (wins(fen)) return fen;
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
