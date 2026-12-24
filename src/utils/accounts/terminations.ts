import { exists, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { NormalizedGame } from "@/bindings";
import type { GameHeaders } from "../treeReducer";
import { gameKey, pgnGameKey, splitPgnGames } from "./retention";

// DuckDB omits Termination. Keep the original reasons across incremental downloads,
// which replace the account PGN. Never infer resignation from a decisive score.
export function indexTerminations(pgn: string) {
    const index = new Map<string, string>();
    for (const game of splitPgnGames(pgn)) {
        const reason = game.match(/^\[Termination "([^"]+)"\]/m)?.[1];
        const result = game.match(/^\[Result "(1-0|0-1)"\]/m)?.[1];
        if (reason && result) index.set(result + "|" + pgnGameKey(game), reason);
    }
    return index;
}

async function readIndex(base: string): Promise<Map<string, string>> {
    const file = base + ".terminations.json";
    if (!(await exists(file))) return new Map();
    return new Map(JSON.parse(await readTextFile(file)));
}

export async function rememberTerminations(pgn: string) {
    if (!(await exists(pgn))) return;
    const base = pgn.slice(0, -4);
    const index = await readIndex(base);
    const entries = indexTerminations(await readTextFile(pgn));
    if (!entries.size) return;
    for (const [key, reason] of entries) index.set(key, reason);
    await writeTextFile(base + ".terminations.json", JSON.stringify([...index]));
}

export async function accountTermination(database: string, headers: GameHeaders) {
    if (!/_chesscom\.duckdb$/i.test(database) || !headers.date || !headers.time) return;
    const base = database.slice(0, -7);
    const key = headers.result + "|" + gameKey(headers);
    const saved = (await readIndex(base)).get(key);
    if (saved) return saved;
    // Databases synced before the index was introduced.
    if (await exists(base + ".pgn")) {
        return indexTerminations(await readTextFile(base + ".pgn")).get(key);
    }
}

const REASONS: [RegExp, string][] = [
    [/checkmate/i, "Checkmate"],
    [/resignation/i, "Resignation"],
    [/on time/i, "Time"],
    [/abandon/i, "Abandoned"],
];

/** How each decided chess.com game of an account ended: a lookup by game. */
export async function accountEndings(database: string) {
    const index = /_chesscom\.duckdb$/i.test(database)
        ? await readIndex(database.slice(0, -7))
        : new Map<string, string>();
    return (game: Pick<NormalizedGame, "result"> & Parameters<typeof gameKey>[0]) => {
        const text = index.get(game.result + "|" + gameKey(game));
        return (text && REASONS.find(([re]) => re.test(text))?.[1]) || null;
    };
}
