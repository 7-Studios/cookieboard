import { makeFen } from "chessops/fen";
import { parsePgn, startingPosition } from "chessops/pgn";
import { parseSan } from "chessops/san";
import type { NormalizedGame } from "@/bindings";

/** Pure helpers for chess.com "Game History"-style game cards and rows. */

export type Speed = "bullet" | "blitz" | "rapid" | "classical" | "daily";

export interface TimeControlInfo {
    /** "3 + 2", "10 min", "1 day" */
    label: string;
    speed: Speed;
}

/**
 * Parses a PGN TimeControl ("180+2", "600", "1/86400"). Speed follows chess.com:
 * estimated duration base + 40 × increment; < 3 min bullet, < 10 blitz, < 30 rapid.
 */
export function parseTimeControl(tc: string | null | undefined): TimeControlInfo | null {
    if (!tc || tc === "-" || tc === "?") return null;
    const daily = /^1\/(\d+)$/.exec(tc);
    if (daily) {
        const days = Math.round(Number(daily[1]) / 86400);
        return { label: `${days} day${days === 1 ? "" : "s"}`, speed: "daily" };
    }
    const m = /^(\d+)(?:\+(\d+))?$/.exec(tc);
    if (!m) return null;
    const base = Number(m[1]);
    const inc = Number(m[2] ?? 0);
    const minutes = base / 60;
    const baseLabel = Number.isInteger(minutes)
        ? String(minutes)
        : minutes.toFixed(1).replace(/\.0$/, "");
    const label = inc > 0 ? `${baseLabel} + ${inc}` : `${baseLabel} min`;
    const total = base + 40 * inc;
    const speed: Speed =
        total < 180 ? "bullet" : total < 600 ? "blitz" : total < 1800 ? "rapid" : "classical";
    return { label, speed };
}

/** Points of each side: "1", "0" or "½" (null when the game is unfinished). */
export function scoreOf(result: NormalizedGame["result"]): { white: string; black: string } | null {
    if (result === "1-0") return { white: "1", black: "0" };
    if (result === "0-1") return { white: "0", black: "1" };
    if (result === "1/2-1/2") return { white: "½", black: "½" };
    return null;
}

/** Result for one player: win, loss or draw (null if unfinished or not playing). */
export function resultFor(
    game: Pick<NormalizedGame, "white" | "black" | "result">,
    player: string | null | undefined,
): "win" | "loss" | "draw" | null {
    if (!player) return null;
    const p = player.toLowerCase();
    const side =
        game.white.toLowerCase() === p ? "white" : game.black.toLowerCase() === p ? "black" : null;
    if (!side || game.result === "*") return null;
    if (game.result === "1/2-1/2") return "draw";
    return (game.result === "1-0") === (side === "white") ? "win" : "loss";
}

/** Full moves played ("N moves"). */
export function moveCount(plies: number | null | undefined): number | null {
    return plies == null ? null : Math.ceil(plies / 2);
}

/** Account owner from an account database file name: `<user>_chesscom.duckdb`. */
export function accountOwner(file: string): string | null {
    const name = file.split(/[\\/]/).pop() ?? "";
    const m = /^(.+)_(chesscom|lichess)\.(duckdb|db3)$/i.exec(name);
    return m ? m[1] : null;
}

export interface FinalPosition {
    fen: string;
    /** "Checkmate", "Stalemate", "Insufficient material" when the board shows it. */
    ending: string | null;
    /** FENs of the first OPENING_PLIES positions, for the opening name lookup. */
    openingFens: string[];
}

const OPENING_PLIES = 40;

/** Final position of the main line. The database keeps no Termination tag, so only
 *  endings visible on the board are reported. */
export function finalPosition(game: Pick<NormalizedGame, "fen" | "moves">): FinalPosition | null {
    try {
        const pgn = parsePgn(`[FEN "${game.fen}"]\n[SetUp "1"]\n\n${game.moves}`)[0];
        if (!pgn) return null;
        const pos = startingPosition(pgn.headers).unwrap();
        const openingFens: string[] = [];
        for (const node of pgn.moves.mainline()) {
            const move = parseSan(pos, node.san);
            if (!move) break;
            pos.play(move);
            if (openingFens.length < OPENING_PLIES) openingFens.push(makeFen(pos.toSetup()));
        }
        const ending = pos.isCheckmate()
            ? "Checkmate"
            : pos.isStalemate()
              ? "Stalemate"
              : pos.isInsufficientMaterial()
                ? "Insufficient material"
                : null;
        return { fen: makeFen(pos.toSetup()), ending, openingFens };
    } catch {
        return null;
    }
}
