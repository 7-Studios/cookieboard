import { fetch } from "@tauri-apps/plugin-http";
import { parseComment, parsePgn } from "chessops/pgn";
import type { Outcome } from "@/bindings";
import { apiHeaders } from "@/utils/http";

/*
 * Watching games while they are played, through the sites' public APIs only.
 *
 * - Lichess streams any ongoing game (`/api/stream/game/{id}`): the whole game so
 *   far, then each move as it is played.
 * - Chess.com's published-data API shows ongoing *daily* games only. Live games
 *   (bullet/blitz/rapid) appear there once they end, so they are not offered.
 */

export type LivePlayer = { name: string; rating?: number };

/** Moves (SAN or UCI) from the start position, with clocks in milliseconds. */
export type LiveSnapshot = {
    moves: string[];
    clocks: (number | undefined)[];
    white?: LivePlayer;
    black?: LivePlayer;
    /** Set once the game has ended. */
    result?: Outcome;
};

// ---------------------------------------------------------------- Lichess

const LICHESS_ID = /^[a-zA-Z0-9]{8}$/;

/** The game id in a Lichess game link (or a bare id), or null for anything else. */
export function parseLichessGameId(input: string): string | null {
    const text = input.trim();
    if (LICHESS_ID.test(text)) return text;
    const match = text.match(/lichess\.org\/([a-zA-Z0-9]{8})(?:[a-zA-Z0-9]{4})?(?:[/?#]|$)/);
    return match ? match[1] : null;
}

/** The id of the game a Lichess user is playing now, or null. */
export async function getLichessPlayingId(username: string): Promise<string | null> {
    const url = `https://lichess.org/api/users/status?ids=${encodeURIComponent(username.trim())}&withGameIds=true`;
    const response = await fetch(url, { headers: apiHeaders() });
    if (!response.ok) throw new Error(`Lichess answered ${response.status}`);
    const users = (await response.json()) as { playingId?: string }[];
    return users[0]?.playingId ?? null;
}

type LichessPlayers = {
    white?: { user?: { name: string }; rating?: number; aiLevel?: number };
    black?: { user?: { name: string }; rating?: number; aiLevel?: number };
};

function lichessPlayer(p: LichessPlayers["white"]): LivePlayer | undefined {
    if (!p) return undefined;
    const name = p.user?.name ?? (p.aiLevel ? `Stockfish level ${p.aiLevel}` : "Anonymous");
    return { name, rating: p.rating };
}

const LICHESS_RUNNING = new Set(["created", "started"]);

export function lichessResult(status: string | undefined, winner?: string): Outcome | undefined {
    if (!status || LICHESS_RUNNING.has(status)) return undefined;
    if (winner === "white") return "1-0";
    if (winner === "black") return "0-1";
    if (status === "aborted" || status === "noStart") return "*";
    return "1/2-1/2";
}

/**
 * Follows a Lichess game until it ends or `signal` aborts, calling `onUpdate`
 * with the whole game after each batch of moves. Reconnects when the stream drops.
 */
export async function watchLichessGame(
    gameId: string,
    signal: AbortSignal,
    onUpdate: (snapshot: LiveSnapshot) => void,
): Promise<void> {
    while (!signal.aborted) {
        const snapshot: LiveSnapshot = { moves: [], clocks: [] };
        try {
            const response = await fetch(`https://lichess.org/api/stream/game/${gameId}`, {
                headers: apiHeaders({ Accept: "application/x-ndjson" }),
                signal,
            });
            if (!response.ok || !response.body)
                throw new Error(`Lichess answered ${response.status}`);
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop() ?? "";
                let changed = false;
                for (const line of lines) {
                    if (line.trim())
                        changed = readLichessLine(JSON.parse(line), snapshot) || changed;
                }
                if (changed) onUpdate({ ...snapshot });
                if (snapshot.result) return;
            }
        } catch (e) {
            if (signal.aborted) return;
            console.warn("Lichess stream failed", e);
        }
        // The stream ended without a result: check whether the game is over.
        const ended = await getLichessEnded(gameId).catch(() => undefined);
        if (ended) {
            onUpdate({ ...snapshot, result: ended });
            return;
        }
        await sleep(3000, signal);
    }
}

/** Applies one stream line to the snapshot; true when it changed. */
export function readLichessLine(
    data: {
        players?: LichessPlayers;
        lm?: string;
        fen?: string;
        wc?: number;
        bc?: number;
        status?: { name?: string } | string;
        winner?: string;
    },
    snapshot: LiveSnapshot,
): boolean {
    let changed = false;
    if (data.players) {
        snapshot.white = lichessPlayer(data.players.white);
        snapshot.black = lichessPlayer(data.players.black);
        changed = true;
    }
    if (data.lm && data.fen) {
        // The clocks are given after the move: the mover is the side not to move.
        const whiteMoved = data.fen.split(" ")[1] === "b";
        const clock = whiteMoved ? data.wc : data.bc;
        snapshot.moves.push(data.lm);
        snapshot.clocks.push(clock === undefined ? undefined : clock * 1000);
        changed = true;
    }
    const status = typeof data.status === "string" ? data.status : data.status?.name;
    const result = lichessResult(status, data.winner);
    if (result) {
        snapshot.result = result;
        changed = true;
    }
    return changed;
}

async function getLichessEnded(gameId: string): Promise<Outcome | undefined> {
    const response = await fetch(`https://lichess.org/game/export/${gameId}?moves=false`, {
        headers: apiHeaders({ Accept: "application/json" }),
    });
    if (!response.ok) return undefined;
    const game = (await response.json()) as { status?: string; winner?: string };
    return lichessResult(game.status, game.winner);
}

// ---------------------------------------------------------------- Chess.com

export type ChessComDailyGame = {
    url: string;
    pgn: string;
    white: string;
    black: string;
    turn: "white" | "black";
    /** Unix seconds by which the side to move must move. */
    moveBy?: number;
};

type ChessComCurrentGame = {
    url: string;
    pgn?: string;
    white: string;
    black: string;
    turn: "white" | "black";
    move_by?: number;
    rules?: string;
};

const nameFromProfile = (profile: string) => profile.split("/").pop() ?? profile;

/** The player's ongoing daily games (standard chess only). */
export async function getChessComDailyGames(player: string): Promise<ChessComDailyGame[]> {
    const url = `https://api.chess.com/pub/player/${encodeURIComponent(player.trim().toLowerCase())}/games`;
    const response = await fetch(url, { headers: apiHeaders() });
    if (response.status === 404) throw new Error("not-found");
    if (!response.ok) throw new Error(`Chess.com answered ${response.status}`);
    const data = (await response.json()) as { games: ChessComCurrentGame[] };
    return data.games
        .filter((g) => (g.rules ?? "chess") === "chess" && g.pgn)
        .map((g) => ({
            url: g.url,
            pgn: g.pgn!,
            white: nameFromProfile(g.white),
            black: nameFromProfile(g.black),
            turn: g.turn,
            moveBy: g.move_by || undefined,
        }));
}

const RESULTS: Outcome[] = ["1-0", "0-1", "1/2-1/2"];

/** Moves, clocks, players and (when over) the result of a chess.com PGN. */
export function snapshotFromPgn(pgn: string): LiveSnapshot {
    const [game] = parsePgn(pgn);
    const snapshot: LiveSnapshot = { moves: [], clocks: [] };
    if (!game) return snapshot;
    for (const node of game.moves.mainline()) {
        snapshot.moves.push(node.san);
        const clock = node.comments?.map((c) => parseComment(c).clock).find((c) => c !== undefined);
        snapshot.clocks.push(clock === undefined ? undefined : clock * 1000);
    }
    const rating = (tag: string) => {
        const n = Number(game.headers.get(tag));
        return Number.isFinite(n) && n > 0 ? n : undefined;
    };
    const white = game.headers.get("White");
    const black = game.headers.get("Black");
    if (white) snapshot.white = { name: white, rating: rating("WhiteElo") };
    if (black) snapshot.black = { name: black, rating: rating("BlackElo") };
    const result = game.headers.get("Result") as Outcome | undefined;
    if (result && RESULTS.includes(result)) snapshot.result = result;
    return snapshot;
}

/**
 * The current state of a chess.com daily game: from the player's ongoing games,
 * or, once it is over, from the monthly archive it ended in. Null when not found.
 */
export async function getChessComGame(player: string, url: string): Promise<LiveSnapshot | null> {
    const ongoing = (await getChessComDailyGames(player)).find((g) => g.url === url);
    if (ongoing) {
        const snapshot = snapshotFromPgn(ongoing.pgn);
        // An ongoing game has no result, whatever the PGN says.
        delete snapshot.result;
        return snapshot;
    }
    // Ended: look in this month's archive, then last month's.
    const now = new Date();
    for (const back of [0, 1]) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
        const month = String(d.getUTCMonth() + 1).padStart(2, "0");
        const archive = `https://api.chess.com/pub/player/${player.toLowerCase()}/games/${d.getUTCFullYear()}/${month}`;
        const response = await fetch(archive, { headers: apiHeaders() });
        if (!response.ok) continue;
        const data = (await response.json()) as { games: { url: string; pgn?: string }[] };
        const game = data.games.find((g) => g.url === url);
        if (game?.pgn) {
            const snapshot = snapshotFromPgn(game.pgn);
            snapshot.result ??= "*";
            return snapshot;
        }
    }
    return null;
}

/** How often a chess.com daily game is polled. */
export const CHESSCOM_POLL_MS = 20_000;

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            resolve();
        });
    });
}
