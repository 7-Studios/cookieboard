import type { Role } from "chessops";
import { parseFen } from "chessops/fen";

/**
 * Exact endgame tables for the mate drills: White (king and one or two pieces)
 * against the lone king. For every position they hold the number of half-moves
 * to mate with perfect play, so the defence, the help and the "best possible"
 * target are exact. Stockfish without tablebases does not find the bishop and
 * knight mate in the time a reply may take.
 *
 * The board is mirrored so that Black's king always stands in the a1-d1-d4
 * triangle. An index is triangle * 64^(n+1) + white king * 64^n + pieces.
 */
export type MatePiece = Extract<Role, "queen" | "rook" | "bishop" | "knight">;

export type MateTable = {
    pieces: MatePiece[];
    /** White to move: half-moves to mate + 1, or 0 when White cannot win. */
    white: Uint8Array;
    /** Black to move, same encoding (1 = already checkmated). */
    black: Uint8Array;
    /** What is left after Black takes the piece at this index, when still winning. */
    after: (MateTable | null)[];
};

const TRIANGLE = [0, 1, 2, 3, 9, 10, 11, 18, 19, 27];
const TRIANGLE_INDEX = new Int8Array(64).fill(-1);
TRIANGLE.forEach((s, i) => (TRIANGLE_INDEX[s] = i));

const mirrorFile = (s: number) => s ^ 7;
const mirrorRank = (s: number) => s ^ 56;
const mirrorDiagonal = (s: number) => ((s & 7) << 3) | (s >> 3);
const onDiagonal = (s: number) => (s & 7) === s >> 3;

/** SYMMETRY[blackKing] maps every square to the mirrored board. */
const SYMMETRY: Uint8Array[] = Array.from({ length: 64 }, (_, king) => {
    const steps: ((s: number) => number)[] = [];
    let k = king;
    const add = (f: (s: number) => number) => {
        steps.push(f);
        k = f(k);
    };
    if ((k & 7) > 3) add(mirrorFile);
    if (k >> 3 > 3) add(mirrorRank);
    if (k >> 3 > (k & 7)) add(mirrorDiagonal);
    return Uint8Array.from({ length: 64 }, (_s, s) => steps.reduce((v, f) => f(v), s));
});

const ROOK_STEPS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
];
const BISHOP_STEPS = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
];
const KNIGHT_STEPS = [
    [1, 2],
    [2, 1],
    [-1, 2],
    [-2, 1],
    [1, -2],
    [2, -1],
    [-1, -2],
    [-2, -1],
];

/** Squares reached from each square, one list per direction. */
function rays(steps: number[][], slides: boolean): number[][][] {
    return Array.from({ length: 64 }, (_, from) =>
        steps
            .map(([df, dr]) => {
                const ray: number[] = [];
                let f = (from & 7) + df;
                let r = (from >> 3) + dr;
                while (f >= 0 && f < 8 && r >= 0 && r < 8) {
                    ray.push(r * 8 + f);
                    if (!slides) break;
                    f += df;
                    r += dr;
                }
                return ray;
            })
            .filter((ray) => ray.length > 0),
    );
}

const RAYS: Record<MatePiece, number[][][]> = {
    queen: rays([...ROOK_STEPS, ...BISHOP_STEPS], true),
    rook: rays(ROOK_STEPS, true),
    bishop: rays(BISHOP_STEPS, true),
    knight: rays(KNIGHT_STEPS, false),
};
const KING_MOVES = rays([...ROOK_STEPS, ...BISHOP_STEPS], false).map((r) => r.flat());

const KINGS_TOUCH = new Uint8Array(64 * 64);
for (let s = 0; s < 64; s++) {
    KINGS_TOUCH[s * 64 + s] = 1;
    for (const to of KING_MOVES[s]) KINGS_TOUCH[s * 64 + to] = 1;
}

/** REACH[piece][from * 64 + to]: the piece attacks `to` on an empty board. */
const REACH = Object.fromEntries(
    Object.entries(RAYS).map(([role, from]) => {
        const reach = new Uint8Array(64 * 64);
        from.forEach((list, s) => list.flat().forEach((to) => (reach[s * 64 + to] = 1)));
        return [role, reach];
    }),
) as Record<MatePiece, Uint8Array>;

/** BETWEEN[(a * 64 + b) * 64 + c]: c stands between a and b on a line. */
const BETWEEN = new Uint8Array(64 * 64 * 64);
for (let a = 0; a < 64; a++) {
    for (const ray of RAYS.queen[a]) {
        ray.forEach((b, i) => {
            for (let j = 0; j < i; j++) BETWEEN[(a * 64 + b) * 64 + ray[j]] = 1;
        });
    }
}

/** `skip` is a piece Black has just taken (-1 for none). */
function attacked(roles: MatePiece[], squares: number[], wk: number, target: number, skip: number) {
    for (let i = 0; i < roles.length; i++) {
        if (i === skip) continue;
        const from = squares[i];
        if (!REACH[roles[i]][from * 64 + target]) continue;
        const line = (from * 64 + target) * 64;
        if (BETWEEN[line + wk]) continue;
        const other = 1 - i;
        if (roles.length === 2 && other !== skip && BETWEEN[line + squares[other]]) continue;
        return true;
    }
    return false;
}

function indexOf(bk: number, wk: number, squares: number[]): number {
    const map = SYMMETRY[bk];
    let index = TRIANGLE_INDEX[map[bk]] * 64 + map[wk];
    for (const s of squares) index = index * 64 + map[s];
    return index;
}

/**
 * Half-moves to mate + 1 with Black to move, from the values of White's
 * positions: 0 while some reply still escapes (or for stalemate).
 */
function blackValue(table: MateTable, bk: number, wk: number, squares: number[]): number {
    let worst = 0;
    for (const to of KING_MOVES[bk]) {
        if (KINGS_TOUCH[wk * 64 + to]) continue;
        const taken = squares.indexOf(to);
        if (attacked(table.pieces, squares, wk, to, taken)) continue;
        let value: number;
        if (taken < 0) {
            value = table.white[indexOf(to, wk, squares)];
        } else {
            const left = table.after[taken];
            value = left
                ? left.white[
                      indexOf(
                          to,
                          wk,
                          squares.filter((_, i) => i !== taken),
                      )
                  ]
                : 0;
        }
        if (value === 0) return 0;
        if (value > worst) worst = value;
    }
    if (worst > 0) return worst + 1;
    return attacked(table.pieces, squares, wk, bk, -1) ? 1 : 0;
}

/** Solves the endgame backwards from every checkmate. */
export function buildMateTable(pieces: MatePiece[]): MateTable {
    const count = pieces.length;
    const size = 10 * 64 ** (count + 1);
    const table: MateTable = {
        pieces,
        white: new Uint8Array(size),
        black: new Uint8Array(size),
        after: pieces.map((_, i) => {
            const left = pieces.filter((_p, j) => j !== i);
            // One bishop or knight cannot mate: losing the other piece draws.
            return left.length === 1 && (left[0] === "rook" || left[0] === "queen")
                ? buildMateTable(left)
                : null;
        }),
    };
    /** Black positions by value, waiting to be expanded. */
    const levels: number[][] = [];
    const settle = (index: number, value: number) => {
        table.black[index] = value;
        (levels[value] ??= []).push(index);
    };
    const squares: number[] = Array.from({ length: count }, () => 0);
    /** Reads the pieces of an index into `squares`; returns White's king. */
    const read = (index: number) => {
        let rest = index;
        for (let i = count - 1; i >= 0; i--) {
            squares[i] = rest & 63;
            rest >>= 6;
        }
        return rest & 63;
    };
    const kingOf = (index: number) => TRIANGLE[Math.floor(index / 64 ** (count + 1))];
    const overlaps = (bk: number, wk: number) => {
        for (let i = 0; i < count; i++) {
            const s = squares[i];
            if (s === bk || s === wk || (i > 0 && s === squares[0])) return true;
        }
        return false;
    };

    // Before any White position is solved, only checkmates (and captures that
    // still lose) have a value.
    for (let index = 0; index < size; index++) {
        const bk = kingOf(index);
        const wk = read(index);
        if (KINGS_TOUCH[wk * 64 + bk] || overlaps(bk, wk)) continue;
        const value = blackValue(table, bk, wk, squares);
        if (value > 0) settle(index, value);
    }

    for (let level = 1; level < levels.length; level++) {
        const solved: number[] = [];
        for (const index of levels[level] ?? []) {
            const bk = kingOf(index);
            const wk = read(index);
            const base = [...squares];
            // White's moves backwards. Before the move Black was not in check.
            const visit = (fromKing: number, piece: number, from: number) => {
                if (piece >= 0) squares[piece] = from;
                if (!attacked(pieces, squares, fromKing, bk, -1)) {
                    const white = indexOf(bk, fromKing, squares);
                    if (table.white[white] === 0) {
                        table.white[white] = level + 1;
                        solved.push(white);
                    }
                }
                if (piece >= 0) squares[piece] = base[piece];
            };
            for (const from of KING_MOVES[wk]) {
                if (KINGS_TOUCH[from * 64 + bk] || base.includes(from)) continue;
                visit(from, -1, 0);
            }
            for (let i = 0; i < count; i++) {
                for (const ray of RAYS[pieces[i]][base[i]]) {
                    for (const from of ray) {
                        if (from === bk || from === wk || base.includes(from)) break;
                        visit(wk, i, from);
                    }
                }
            }
        }
        for (const index of solved) {
            const bk = kingOf(index);
            const wk = read(index);
            for (const from of KING_MOVES[bk]) {
                if (KINGS_TOUCH[wk * 64 + from] || squares.includes(from)) continue;
                const black = indexOf(from, wk, squares);
                if (table.black[black] === 0) {
                    const value = blackValue(table, from, wk, squares);
                    if (value > 0) settle(black, value);
                }
                // A king on the long diagonal has two mirrored indexes.
                if (onDiagonal(SYMMETRY[from][from])) {
                    const map = SYMMETRY[from];
                    const twin = indexOf(
                        map[from],
                        mirrorDiagonal(map[wk]),
                        squares.map((s) => mirrorDiagonal(map[s])),
                    );
                    if (table.black[twin] === 0 && table.black[black] > 0) {
                        settle(twin, table.black[black]);
                    }
                }
            }
        }
    }
    return table;
}

export type MateMove = {
    from: number;
    to: number;
    /** Half-moves to mate after the move, or null when it lets Black draw. */
    plies: number | null;
};

type Placement = { turn: "white" | "black"; bk: number; wk: number; squares: number[] };

/** The table with the pieces of the position (after a capture, a smaller one). */
function locate(table: MateTable, fen: string): { table: MateTable; at: Placement } | null {
    const setup = parseFen(fen);
    if (setup.isErr) return null;
    const { board, turn } = setup.value;
    const wk = board.kingOf("white");
    const bk = board.kingOf("black");
    if (wk === undefined || bk === undefined || board.black.size() !== 1) return null;
    for (const candidate of [table, ...table.after]) {
        if (!candidate || board.white.size() !== candidate.pieces.length + 1) continue;
        const free = new Map<Role, number[]>();
        const squares: number[] = [];
        for (const role of candidate.pieces) {
            if (!free.has(role)) free.set(role, [...board.pieces("white", role)]);
            const square = free.get(role)!.shift();
            if (square !== undefined) squares.push(square);
        }
        if (squares.length === candidate.pieces.length) {
            return { table: candidate, at: { turn, bk, wk, squares } };
        }
    }
    return null;
}

/** Half-moves to mate with perfect play, or null when White cannot win. */
export function pliesToMate(table: MateTable, fen: string): number | null {
    const found = locate(table, fen);
    if (!found) return null;
    const { at } = found;
    const values = at.turn === "white" ? found.table.white : found.table.black;
    const value = values[indexOf(at.bk, at.wk, at.squares)];
    return value > 0 ? value - 1 : null;
}

/** Moves White needs to mate with perfect play, or null when White cannot win. */
export function movesToMate(table: MateTable, fen: string): number | null {
    const plies = pliesToMate(table, fen);
    return plies === null ? null : Math.ceil(plies / 2);
}

/** Every legal move of the side to move, with what it leads to. */
export function rateMoves(table: MateTable, fen: string): MateMove[] {
    const found = locate(table, fen);
    if (!found) return [];
    const {
        table: { pieces, white, black, after },
        at: { turn, bk, wk, squares },
    } = found;
    const moves: MateMove[] = [];
    const add = (from: number, to: number, value: number) =>
        moves.push({ from, to, plies: value > 0 ? value - 1 : null });

    if (turn === "black") {
        for (const to of KING_MOVES[bk]) {
            if (KINGS_TOUCH[wk * 64 + to]) continue;
            const taken = squares.indexOf(to);
            if (attacked(pieces, squares, wk, to, taken)) continue;
            const values = taken < 0 ? white : after[taken]?.white;
            const left = squares.filter((_, i) => i !== taken);
            add(bk, to, values?.[indexOf(to, wk, left)] ?? 0);
        }
        return moves;
    }
    for (const to of KING_MOVES[wk]) {
        if (KINGS_TOUCH[to * 64 + bk] || squares.includes(to)) continue;
        add(wk, to, black[indexOf(bk, to, squares)]);
    }
    squares.forEach((from, i) => {
        for (const ray of RAYS[pieces[i]][from]) {
            for (const to of ray) {
                if (to === bk || to === wk || squares.includes(to)) break;
                add(
                    from,
                    to,
                    black[
                        indexOf(
                            bk,
                            wk,
                            squares.map((s, j) => (j === i ? to : s)),
                        )
                    ],
                );
            }
        }
    });
    return moves;
}

/** White's fastest win, or null when there is none. */
export function bestAttack(table: MateTable, fen: string): MateMove | null {
    let best: MateMove | null = null;
    for (const move of rateMoves(table, fen)) {
        if (move.plies !== null && (best === null || move.plies < best.plies!)) best = move;
    }
    return best;
}

/** Black's toughest reply: a draw when there is one, else the longest mate. */
export function bestDefence(
    table: MateTable,
    fen: string,
    random: () => number = Math.random,
): MateMove | null {
    const moves = rateMoves(table, fen);
    if (moves.length === 0) return null;
    const worth = (m: MateMove) => m.plies ?? Infinity;
    const top = Math.max(...moves.map(worth));
    const best = moves.filter((m) => worth(m) === top);
    return best[Math.floor(random() * best.length)];
}
