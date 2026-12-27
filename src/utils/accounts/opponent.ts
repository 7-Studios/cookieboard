import { Chess, makeUci } from "chessops";
import { INITIAL_FEN } from "chessops/fen";
import { parsePgn, parseComment } from "chessops/pgn";
import { parseSan } from "chessops/san";
import { z } from "zod";
import type { StatsData } from "@/bindings";
import { apiHeaders } from "@/utils/http";
import { readMonth, writeMonth } from "./monthCache";
import { countSpeeds, eligibleGames, idealSplit, type SampleSettings } from "./sample";
import { accountGames, type AccountSource, type Game } from "./stats";

export type Site = "Chess.com" | "Lichess";
/** Why the search for games ended. */
export type Stop = "complete" | "exhausted" | "limit";
export interface Opponent extends AccountSource {
    site: Site;
    /** Starting position and moves of each game, by `report_hash`. */
    lines: Map<string, string>;
    stop: Stop;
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

const LIMITS = {
    /** Monthly files read of a Chess.com player who has few games that count... */
    months: 36,
    /** ...and of one who already filled the sample, though not with the wanted split. */
    monthsWhenFull: 12,
    /** Games of each speed when the whole year is asked for. */
    year: 1000,
    /** Games in each Lichess request, and requests in a search. */
    batch: 100,
    batches: 24,
};

export const opponentFile = (site: Site, player: string) =>
    "public/" + site + "/" + player.toLowerCase();

/** Finished standard games of the player in the PGN, with the moves checked. */
export function parseOpponent(site: Site, player: string, pgn: string) {
    const lines = new Map<string, string>();
    const file = opponentFile(site, player);
    const games: StatsData[] = [];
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
            moves.push(makeUci(m));
            pos.play(m);
        }
        if (!valid || !clocks.length) continue;
        const line = INITIAL_FEN + "\n" + moves.join(" ");
        const time = h.get("UTCTime") ?? null;
        const hash = [file, h.get("Link") ?? h.get("Site"), date, time, white, line].join("|");
        if (lines.has(hash)) continue;
        lines.set(hash, line);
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
    return { games, lines };
}

const archivesSchema = z.object({ archives: z.array(z.string()) });
const monthSchema = z.object({
    games: z.array(
        z.object({
            rules: z.string(),
            time_class: z.string().optional(),
            pgn: z.string().optional(),
        }),
    ),
});

/** Months and batches of this session, so another filter does not download them again. */
const downloaded = new Map<string, { at: number; pgns: string[] }>();
/** New games can appear in the current month and at the top of a Lichess list. */
const FRESH_MS = 5 * 60 * 1000;
const KEPT_DOWNLOADS = 150;

async function cached(key: string, load: () => Promise<string[]>, lasting: boolean) {
    const known = downloaded.get(key);
    if (known && (lasting || Date.now() - known.at < FRESH_MS)) return known.pgns;
    const pgns = (lasting && (await readMonth(key))) || (await load());
    downloaded.delete(key);
    downloaded.set(key, { at: Date.now(), pgns });
    if (downloaded.size > KEPT_DOWNLOADS) downloaded.delete(downloaded.keys().next().value!);
    return pgns;
}

export interface Progress extends Record<"rapid" | "blitz", number> {
    /** The day the search has gone back to, as YYYY.MM.DD. */
    back: string | null;
}

/**
 * The public games a sample needs. Goes back in time, one request after the other as both
 * sites ask, until both speeds are filled, the history ends or a limit is reached.
 */
export async function loadOpponent(
    site: Site,
    name: string,
    settings: SampleSettings,
    signal: AbortSignal,
    request: typeof fetch,
    onProgress: (progress: Progress) => void = () => {},
): Promise<Opponent> {
    const player = name.trim();
    if (!validName(player)) throw new ImportFailure("invalid");
    const year = new Date().getFullYear();
    const wanted = idealSplit(settings);
    const total = settings.size === "year" ? LIMITS.year : settings.size;
    const found = new Map<string, StatsData>();
    const lines = new Map<string, string>();
    let counts = { rapid: 0, blitz: 0 };
    let back: string | null = null;

    const read = async (url: string, accept: string) => {
        const res = await request(url, { signal, headers: apiHeaders({ Accept: accept }) });
        signal.throwIfAborted();
        if (!res.ok)
            throw new ImportFailure(
                res.status === 404 ? "missing" : res.status === 429 ? "rate" : "network",
            );
        return res;
    };
    /** Parses a few games at a time, so the interface stays responsive. */
    const add = async (pgns: string[]) => {
        const batch: Game[] = [];
        for (let i = 0; i < pgns.length; i += 15) {
            const parsed = parseOpponent(site, player, pgns.slice(i, i + 15).join("\n\n"));
            for (const [hash, line] of parsed.lines) lines.set(hash, line);
            for (const game of parsed.games) found.set(game.report_hash!, game);
            batch.push(...accountGames([{ site, player, file: "", games: parsed.games }]));
            await new Promise((resolve) => setTimeout(resolve));
            signal.throwIfAborted();
        }
        const source = { site, player, file: "", games: [...found.values()] };
        counts = countSpeeds(eligibleGames(accountGames([source]), settings, year));
        back = batch.reduce((min, g) => (min && min < g.date ? min : g.date), back);
        onProgress({ ...counts, back });
        return batch;
    };
    const enough = () => counts.rapid >= wanted.rapid && counts.blitz >= wanted.blitz;
    const full = () => counts.rapid + counts.blitz >= total;

    async function chessCom(): Promise<Stop> {
        const base = "https://api.chess.com/pub/player/" + player.toLowerCase() + "/games/";
        const json = async (url: string) => (await read(url, "application/json")).json();
        const { archives } = archivesSchema.parse(await json(base + "archives"));
        const current = new Date().toISOString().slice(0, 7).replace("-", "/");
        const last = settings.until.slice(0, 7).replace("-", "/");
        const months = archives
            // Only the month is taken from the answer: the address is always ours.
            .flatMap((url) => /\/(\d{4}\/\d\d)$/.exec(url)?.[1] ?? [])
            .filter((month) => !last || month <= last)
            .filter((month) => settings.size !== "year" || month.startsWith(year + "/"))
            .sort()
            .reverse();
        for (const [i, month] of months.entries()) {
            if (enough()) return "complete";
            if (i >= (full() ? LIMITS.monthsWhenFull : LIMITS.months)) return "limit";
            const key = opponentFile(site, player) + "/" + month;
            const lasting = month < current;
            const pgns = await cached(
                key,
                async () => {
                    const { games } = monthSchema.parse(await json(base + month));
                    const pgns = games.flatMap((g) =>
                        g.rules === "chess" && g.pgn && !/^(bullet|daily)$/.test(g.time_class ?? "")
                            ? [g.pgn]
                            : [],
                    );
                    if (lasting) void writeMonth(key, pgns).catch(() => {});
                    return pgns;
                },
                lasting,
            );
            await add(pgns);
        }
        return enough() && settings.size !== "year" ? "complete" : "exhausted";
    }

    async function lichess(): Promise<Stop> {
        const start = settings.until ? Date.parse(settings.until + "T23:59:59Z") + 1000 : null;
        const since = settings.size === "year" ? Date.UTC(year, 0, 1) : null;
        const cursor = { rapid: start, blitz: start };
        const ended = { rapid: wanted.rapid === 0, blitz: wanted.blitz === 0 };
        const speeds = ["rapid", "blitz"] as const;
        const lack = (speed: "rapid" | "blitz") => {
            const other = speed === "rapid" ? "blitz" : "rapid";
            // The places the other speed cannot fill.
            const goal = ended[other]
                ? total - Math.min(counts[other], total)
                : Math.min(wanted[speed], total);
            return ended[speed] ? 0 : goal - counts[speed];
        };
        for (let i = 0; ; i++) {
            const speed = speeds.find((s) => lack(s) > 0);
            if (!speed) break;
            if (i >= LIMITS.batches) return "limit";
            // A little more than needed: some games do not count (abandoned, other positions).
            const max = Math.min(LIMITS.batch, Math.ceil(lack(speed) * 1.1) + 2);
            const query = new URLSearchParams({
                max: String(max),
                perfType: speed,
                clocks: "true",
                opening: "true",
                ...(cursor[speed] && { until: String(cursor[speed]) }),
                ...(since && { since: String(since) }),
            });
            const url = "https://lichess.org/api/games/user/" + player + "?" + query;
            const pgns = await cached(
                url,
                async () => {
                    const text = await (await read(url, "application/x-chess-pgn")).text();
                    return text.split(/\n\n(?=\[Event )/).filter((pgn) => pgn.trim());
                },
                false,
            );
            const before = found.size;
            await add(pgns);
            const times = pgns.flatMap((pgn) => {
                const at = Date.parse(
                    (/\[UTCDate "([\d.]+)"/.exec(pgn)?.[1] ?? "").replaceAll(".", "-") +
                        "T" +
                        /\[UTCTime "([\d:]+)"/.exec(pgn)?.[1] +
                        "Z",
                );
                return Number.isNaN(at) ? [] : [at];
            });
            // Headers have no milliseconds: the second is asked for again, and skipped if known.
            const next = times.length ? Math.min(...times) + 999 : null;
            ended[speed] =
                pgns.length < max || !next || (next === cursor[speed] && found.size === before);
            cursor[speed] = next;
        }
        if (settings.size === "year")
            return counts.rapid >= total || counts.blitz >= total ? "limit" : "exhausted";
        return full() ? "complete" : "exhausted";
    }

    let stop: Stop;
    try {
        stop = await (site === "Lichess" ? lichess() : chessCom());
    } catch (e) {
        if (e instanceof z.ZodError) throw new ImportFailure("network");
        throw e;
    }
    if (!counts.rapid && !counts.blitz) throw new ImportFailure("empty");
    return {
        file: opponentFile(site, player),
        site,
        player,
        games: [...found.values()],
        lines,
        stop,
    };
}
