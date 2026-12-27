import { Chess, makeUci } from "chessops";
import { INITIAL_FEN } from "chessops/fen";
import { parsePgn, parseComment } from "chessops/pgn";
import { parseSan } from "chessops/san";
import type { StatsData } from "@/bindings";
import type { AccountSource, Game } from "./stats";
import { apiHeaders } from "@/utils/http";

export type Site = "Chess.com" | "Lichess";
export interface Opponent extends AccountSource {
    lines: Map<string, string>;
    starts: Map<string, string[]>;
}
export type Failure = "invalid" | "missing" | "empty" | "rate" | "network";
export class ImportFailure extends Error {
    constructor(public reason: Failure) {
        super(reason);
    }
}
export function validName(name: string) {
    return /^[a-z0-9_-]{1,32}$/i.test(name);
}

export function parseOpponent(site: Site, player: string, pgn: string): Opponent {
    const lines = new Map<string, string>();
    const starts = new Map<string, string[]>();
    const file = "public/" + site + "/" + player.toLowerCase();
    const games: StatsData[] = [];
    const seen = new Set<string>();
    for (const game of parsePgn(pgn)) {
        const h = game.headers;
        const white = h.get("White")?.toLowerCase() === player.toLowerCase();
        if (!white && h.get("Black")?.toLowerCase() !== player.toLowerCase()) continue;
        const result = h.get("Result");
        if (!result || !["1-0", "0-1", "1/2-1/2"].includes(result)) continue;
        if (
            (h.has("FEN") && h.get("FEN") !== INITIAL_FEN) ||
            !/^(standard|chess|normal)$/i.test(h.get("Variant") ?? "standard")
        )
            continue;
        const date = h.get("UTCDate") ?? h.get("Date");
        if (!date || !/^\d{4}\.\d{2}\.\d{2}$/.test(date)) continue;
        const pos = Chess.default(),
            moves: string[] = [],
            san: string[] = [],
            clocks: (number | null)[] = [];
        let valid = true;
        for (const node of game.moves.mainline()) {
            const m = parseSan(pos, node.san);
            if (!m) {
                valid = false;
                break;
            }
            if ((pos.turn === "white") === white)
                clocks.push(parseComment(node.comments?.join(" ") ?? "").clock ?? null);
            if (san.length < 8) san.push(node.san);
            moves.push(makeUci(m));
            pos.play(m);
        }
        if (!valid || !clocks.length) continue;
        const line = INITIAL_FEN + "\n" + moves.join(" ");
        const time = h.get("UTCTime") ?? null;
        const id = [h.get("Link") ?? h.get("Site"), date, time, white, line].join("|");
        if (seen.has(id)) continue;
        seen.add(id);
        const hash = file + "/" + games.length;
        lines.set(hash, line);
        starts.set(hash, san);
        const eco = h.get("ECOUrl")?.split("/openings/")[1]?.replaceAll("-", " ");
        const rating = (key: string) => {
            const value = Number(h.get(key));
            return Number.isInteger(value) && value > 0 && value <= 10000 ? value : null;
        };
        games.push({
            report_hash: hash,
            is_player_white: white,
            player_elo: rating(white ? "WhiteElo" : "BlackElo") ?? 0,
            opponent_elo: rating(white ? "BlackElo" : "WhiteElo"),
            opponent: h.get(white ? "Black" : "White") ?? "",
            time_control: h.get("TimeControl") ?? "",
            opening: h.get("Opening") ?? eco ?? h.get("ECO") ?? null,
            date,
            utc_time: time,
            clocks,
            elapsed: null,
            result: result === "1/2-1/2" ? "Drawn" : (result === "1-0") === white ? "Won" : "Lost",
        });
    }
    games.sort((a, b) => (a.date + (a.utc_time ?? "")).localeCompare(b.date + (b.utc_time ?? "")));
    return { file, site, player, lines, starts, games: games.slice(-500) };
}

export async function loadOpponent(
    site: Site,
    name: string,
    signal: AbortSignal,
    request: typeof fetch,
) {
    const player = name.trim();
    if (!validName(player)) throw new ImportFailure("invalid");
    const read = async (url: string, accept: string) => {
        const res = await request(url, { signal, headers: apiHeaders({ Accept: accept }) });
        if (!res.ok)
            throw new ImportFailure(
                res.status === 404 ? "missing" : res.status === 429 ? "rate" : "network",
            );
        return res;
    };
    let data: Opponent;
    if (site === "Lichess") {
        const response = await read(
            "https://lichess.org/api/games/user/" +
                player +
                "?max=500&clocks=true&opening=true&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence",
            "application/x-chess-pgn",
        );
        data = parseOpponent(site, player, await response.text());
    } else {
        const base = "https://api.chess.com/pub/player/" + player.toLowerCase() + "/games/";
        const { archives } = (await (await read(base + "archives", "application/json")).json()) as {
            archives: string[];
        };
        const records: string[] = [];
        for (const url of archives.slice(-12).reverse()) {
            const month = url.match(/\/(\d{4}\/\d\d)$/)?.[1];
            if (!month) continue;
            const { games } = (await (await read(base + month, "application/json")).json()) as {
                games: { rules: string; pgn: string }[];
            };
            for (const g of games.reverse()) {
                if (g.rules === "chess" && g.pgn) records.push(g.pgn);
                if (records.length >= 500) break;
            }
            if (records.length >= 500) break;
        }
        data = parseOpponent(site, player, records.join("\n\n"));
    }
    if (!data.games.length) throw new ImportFailure("empty");
    return data;
}

// Group by the actual decision point, so 1...c5 vs 1.e4 isn't mixed with 1...c5 vs 1.d4.
export function repertoire(games: Game[], source: Opponent, white: boolean, prefix: string[]) {
    const choices = new Map<string, { san: string; count: number; points: number }>();
    let total = 0;
    for (const game of games) {
        if (game.is_player_white !== white) continue;
        const line = source.starts.get(game.report_hash!);
        if (!line || !prefix.every((m, i) => line[i] === m)) continue;
        const san = line[prefix.length];
        if (!san) continue;
        total++;
        const choice = choices.get(san) ?? { san, count: 0, points: 0 };
        choice.count++;
        choice.points += game.result === "Won" ? 1 : game.result === "Drawn" ? 0.5 : 0;
        choices.set(san, choice);
    }
    return { total, choices: [...choices.values()].sort((a, b) => b.count - a.count) };
}

export type TrainingLine = { moves: string[]; opponentWhite: boolean };
export function trainingLine(san: string[], opponentWhite: boolean): TrainingLine | null {
    if (!san.length) return null;
    const pos = Chess.default();
    const moves: string[] = [];
    for (const token of san) {
        const move = parseSan(pos, token);
        if (!move) return null;
        moves.push(makeUci(move));
        pos.play(move);
    }
    if (pos.isEnd()) return null;
    return { moves, opponentWhite };
}
