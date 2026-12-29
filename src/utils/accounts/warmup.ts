import { opposite, parseUci, type Color } from "chessops";
import { atomWithStorage } from "jotai/utils";
import type { BestMoves } from "@/bindings";
import { positionFromFen } from "@/utils/chessops";
import { winPercent } from "@/utils/classification/classify";
import { CLASSIFICATION_CONFIG } from "@/utils/classification/config";
import type { ClassifiedMove } from "@/utils/classification/types";
import type { GameReport } from "@/utils/reports/format";
import { reviewMistakes } from "@/utils/reports/mistakes";
import { tacticAfter } from "@/utils/reports/tactics";
import { pieceValue, winsMaterial } from "@/utils/reports/themes";
import { moveTimes } from "./moveTime";
import { errorKey } from "./practice";
import { lineTrade } from "./practiceLines";
import type { Game } from "./stats";

/**
 * The warm-up before playing: three levels that get harder, then the player's own openings.
 * Each stage ends by the clock, once the position on the board is answered.
 */
export const STAGES = ["wake", "see", "decide", "opening"] as const;
export type Stage = (typeof STAGES)[number];
export const LEVELS = ["wake", "see", "decide"] as const;
export type Level = (typeof LEVELS)[number];

export const STAGE_SECONDS: Record<Stage, number> = {
    wake: 120,
    see: 180,
    decide: 240,
    opening: 60,
};
export const DURATIONS = [3, 5, 10] as const;
export type Duration = (typeof DURATIONS)[number];

export interface WarmupPlan {
    minutes: Duration;
    stages: Stage[];
    seconds: Record<Stage, number>;
}

/** Round cumulative boundaries so every selection adds up to the chosen time. */
export function warmupPlan(minutes: Duration, selected: Stage[]): WarmupPlan {
    const stages = STAGES.filter((stage) => selected.includes(stage));
    if (!stages.length) throw new Error("Select at least one warm-up stage");
    const total = stages.reduce((sum, stage) => sum + STAGE_SECONDS[stage], 0);
    const seconds = { wake: 0, see: 0, decide: 0, opening: 0 };
    let weight = 0;
    let previous = 0;
    for (const stage of stages) {
        weight += STAGE_SECONDS[stage];
        const boundary = Math.round((minutes * 60 * weight) / total);
        seconds[stage] = boundary - previous;
        previous = boundary;
    }
    return { minutes, stages, seconds };
}

/** Seconds to answer each position. */
export const ANSWER_SECONDS: Record<Level, number> = { wake: 10, see: 25, decide: 20 };

/** Newest games whose reports give positions. */
export const WARMUP_GAMES = 100;
/** Fewer analysed games than this make short levels. */
export const ENOUGH_GAMES = 25;
/** Days until a position that was answered right comes back; the easy ones are only for speed. */
const REST_DAYS: Record<Level, number> = { wake: 2, see: 5, decide: 5 };

/**
 * Kinds of position in each level, easiest first. The order of the tactics follows how often
 * they are found in fast games; in the last level, a single good move is harder than several.
 */
const KINDS = {
    wake: ["free", "mate1"],
    see: ["free", "mate1", "punish", "combo", "mate3", "mate2", "pin", "fork"],
    decide: ["several", "single"],
} as const;
type Tactic = Exclude<(typeof KINDS)["see"][number], "punish">;
export type Kind = (typeof KINDS)[Level][number];

export interface WarmupPosition extends Reference {
    key: string;
    level: Level;
    kind: Kind;
    fen: string;
    /** The side to move, which the player takes. */
    color: Color;
    /** Principal variation, including the first move. */
    line: string[];
    /** The move before the position. */
    last: string | null;
    /** The player's move in the game: the one to avoid or, when `punish`, to punish. */
    played: ClassifiedMove;
    /** The position's key in Puzzles, when it comes from one of the player's errors. */
    puzzle: string | null;
}

/** Losing less than this (in winning chances) is still a good move. */
export const GOOD_LOSS = CLASSIFICATION_CONFIG.good;
/** The second move must be this much worse for a position to have one clear answer. */
const CLEAR_GAP = 10;
/** Easy positions are those the player solved within this many seconds in the game. */
const QUICK_SECONDS = 6;
/** Where most games are decided, with the result still open. */
const DECIDE = { from: 7, to: 30, minWin: 25, maxWin: 90 };

function mateIn(line: BestMoves, color: Color) {
    const { type, value } = line.score.value;
    const n = color === "white" ? value : -value;
    return type === "mate" && n > 0 ? n : null;
}

/** The concrete idea behind the best line, or null for a quiet move. */
function tacticOf(fen: string, line: BestMoves, color: Color): Tactic | null {
    const mate = mateIn(line, color);
    if (mate) return mate <= 3 ? (`mate${mate}` as Tactic) : null;
    const best = line.uciMoves[0];
    if (winsMaterial(fen, best)) return "free";
    const tactic = tacticAfter(fen, best);
    if (tactic) return tactic.kind;
    const trade = lineTrade(fen, line.uciMoves, color, 1);
    if (!trade) return null;
    const worth = (roles: typeof trade.won) => roles.reduce((sum, r) => sum + pieceValue[r], 0);
    return worth(trade.won) - worth(trade.lost) >= 2 ? "combo" : null;
}

/** Taking back on the square where a piece was just taken: a reflex, nothing to find. */
function takesBack(before: ClassifiedMove | undefined, best: string) {
    return !!before?.san.includes("x") && before.uci.slice(2, 4) === best.slice(2, 4);
}

/** Every position of one analysed game that suits the warm-up. */
export function warmupPositions(report: GameReport, game: Game): WarmupPosition[] {
    const me: Color = game.is_player_white ? "white" : "black";
    const times = moveTimes(game);
    const errors = new Set(reviewMistakes(report, me));
    const out: WarmupPosition[] = [];

    /** The position after `ply` moves, for the side to move. */
    const position = (ply: number, color: Color) => {
        const [first, second] = report.analysis[ply]?.best ?? [];
        const fen = ply ? report.classified[ply - 1]?.fenAfter : report.initialFen;
        // With a single line there was a single legal move, and nothing to choose.
        if (!fen || !first?.uciMoves[0] || !second?.uciMoves[0]) return null;
        const win = winPercent(first.score.value, color);
        const gap = win - winPercent(second.score.value, color);
        const mate = mateIn(first, color);
        const before = report.classified[ply - 1];
        const reflex = takesBack(before, first.uciMoves[0]);
        const clear = gap >= CLEAR_GAP || (mate !== null && mate <= 3);
        // Keep tactics with two equally strong solutions, too.
        const multiple =
            !clear &&
            !reflex &&
            gap < CLASSIFICATION_CONFIG.excellent &&
            !!tacticOf(fen, second, color);
        const evaluation = reference(report.analysis[ply].best, color);
        const actual = report.classified[ply];
        if (
            actual &&
            actual.color === color &&
            mate === null &&
            actual.loss != null &&
            actual.uci !== evaluation.best &&
            !evaluation.alternatives.some((a) => a.uci === actual.uci)
        ) {
            evaluation.alternatives.push({
                uci: actual.uci,
                verdict: gradeLoss(actual.loss, true),
            });
        }
        return {
            tactic: (clear || multiple) && !reflex ? tacticOf(fen, first, color) : null,
            single: gap >= GOOD_LOSS,
            base: {
                fen,
                color,
                ...evaluation,
                line: first.uciMoves,
                last: before?.uci ?? null,
            },
        };
    };

    for (const played of report.classified) {
        const { ply } = played;
        if (played.color !== me) {
            // What the opponent found is as easy, and as good for speed, from their side.
            const theirs = position(ply - 1, opposite(me));
            const easy = theirs?.tactic === "free" || theirs?.tactic === "mate1";
            if (easy && (played.uci === theirs.base.best || played.san.endsWith("#")))
                out.push({
                    ...theirs.base,
                    key: `${errorKey({ game, ply })}:wake`,
                    level: "wake",
                    kind: theirs.tactic!,
                    played,
                    puzzle: null,
                });
            continue;
        }
        const error = errors.has(played);
        const id = errorKey({ game, ply });
        const puzzle = error && played.bestUci ? id : null;
        const own = position(ply - 1, me);
        const add = (level: Level, kind: Kind, base: NonNullable<typeof own>["base"]) =>
            out.push({ ...base, key: `${id}:${level}`, level, kind, played, puzzle });

        if (own?.tactic) {
            const found = played.uci === own.base.best || played.san.endsWith("#");
            const time = times[Math.ceil(ply / 2) - 1];
            if (!found) {
                if (
                    !own.base.alternatives.some(
                        (a) => a.uci === played.uci && a.verdict === "excellent",
                    )
                )
                    add("see", own.tactic, own.base);
            } else if (
                (own.tactic === "free" || own.tactic === "mate1") &&
                (time == null || time <= QUICK_SECONDS)
            )
                add("wake", own.tactic, own.base);
        }
        if (!error) continue;
        const move = Math.ceil(ply / 2);
        const win = played.winBefore ?? 0;
        if (
            own &&
            move >= DECIDE.from &&
            move <= DECIDE.to &&
            win >= DECIDE.minWin &&
            win <= DECIDE.maxWin
        )
            add("decide", own.single ? "single" : "several", own.base);
        // The same error from the other side of the board: what does it allow?
        const reply = position(ply, opposite(me));
        if (reply?.tactic)
            out.push({
                ...reply.base,
                key: `${id}:punish`,
                level: "see",
                kind: "punish",
                played,
                puzzle,
            });
    }
    return out;
}

/** Positions answered before, by key: when, and whether the answer was right. */
export type Seen = Record<string, { at: number; right: boolean }>;
export const warmupSeenAtom = atomWithStorage<Seen>("warmup-seen", {}, undefined, {
    getOnInit: true,
});
const DAY = 86_400_000;

/** `seen` with one more answer and without those old enough to be forgotten. */
export function remember(seen: Seen, key: string, right: boolean, now = Date.now()): Seen {
    const recent = Object.entries(seen).filter(([, s]) => now - s.at < 30 * DAY);
    return { ...Object.fromEntries(recent), [key]: { at: now, right } };
}

/** How hard the next position of a level is: a place in `KINDS`, moved by the last answers. */
export interface Pace {
    rung: number;
    /** Right answers in a row, or wrong ones when negative. */
    streak: number;
}
export const firstPace = (level: Level): Pace => ({ rung: level === "see" ? 2 : 0, streak: 0 });

/** Three right answers in a row bring harder positions; two wrong ones, easier. */
export function nextPace(level: Level, { rung, streak }: Pace, right: boolean): Pace {
    const run = right ? Math.max(streak, 0) + 1 : Math.min(streak, 0) - 1;
    if (run === 3) return { rung: Math.min(rung + 1, KINDS[level].length - 1), streak: 0 };
    if (run === -2) return { rung: Math.max(rung - 1, 0), streak: 0 };
    return { rung, streak: run };
}

/** The error behind a position, shared by every exercise made from the same move. */
const source = (p: WarmupPosition) => p.key.slice(0, p.key.lastIndexOf(":"));

/**
 * The next position of a level: close to the player's pace and, among those, one never seen
 * before any other. Positions answered right in the last days only come back when there is
 * nothing else, the oldest first, and those of this session (`used`) never do. Null when the
 * level has none left.
 */
export function nextPosition(
    pool: WarmupPosition[],
    level: Level,
    pace: Pace,
    seen: Seen,
    used: WarmupPosition[],
    now = Date.now(),
    random: () => number = Math.random,
): WarmupPosition | null {
    const sources = new Set(used.map(source));
    const unused = pool.filter((p) => p.level === level && !sources.has(source(p)));
    if (!unused.length) return null;
    const oldest = (list: WarmupPosition[]) =>
        list.reduce((a, b) => (seen[a.key].at <= seen[b.key].at ? a : b));
    const free = unused.filter((p) => {
        const last = seen[p.key];
        return !last || !last.right || now - last.at >= REST_DAYS[level] * DAY;
    });
    if (!free.length) return oldest(unused);
    const kinds = KINDS[level] as readonly Kind[];
    const distance = (kind: Kind) => Math.abs(kinds.indexOf(kind) - pace.rung);
    // The kinds beside the current one also come up, so a level is not all the same.
    const available = [...new Set(free.map((p) => p.kind))].sort(
        (a, b) => distance(a) - distance(b),
    );
    const near = available.filter((kind) => distance(kind) <= 1);
    const kind =
        near.length > 1 && distance(near[0]) === 0 && random() < 0.4
            ? near[1 + Math.floor(random() * (near.length - 1))]
            : available[0];
    const options = free.filter((p) => p.kind === kind);
    const fresh = options.filter((p) => !seen[p.key]);
    if (fresh.length) return fresh[Math.floor(random() * fresh.length)];
    return oldest(options);
}

/** One stage's score. */
export interface Score {
    right: number;
    total: number;
}
export interface WarmupResult {
    minutes?: Duration;
    at: number;
    scores: Record<Stage, Score>;
}
/** Finished warm-ups, oldest first. */
export const warmupHistoryAtom = atomWithStorage<WarmupResult[]>("warmup-history", [], undefined, {
    getOnInit: true,
});
export const HISTORY_SIZE = 60;

export const warmedUpToday = (history: WarmupResult[], now = Date.now()) => {
    const last = history.at(-1);
    return !!last && new Date(last.at).toDateString() === new Date(now).toDateString();
};

/** Older sessions used the ten-minute preset. Only compare equivalent drills. */
export function comparableWarmups(result: WarmupResult, history: WarmupResult[]) {
    return history.filter(
        (previous) =>
            (previous.minutes ?? 10) === (result.minutes ?? 10) &&
            STAGES.every(
                (stage) => previous.scores[stage].total > 0 === result.scores[stage].total > 0,
            ),
    );
}

/** Warm-ups needed before comparing one with the usual. */
export const USUAL_AFTER = 5;

/** Share of right answers in earlier warm-ups, or null while there are too few. */
export function usualShare(history: WarmupResult[], stage: Stage) {
    if (history.length < USUAL_AFTER) return null;
    const sum = (key: keyof Score) => history.reduce((n, r) => n + r.scores[stage][key], 0);
    return sum("total") ? sum("right") / sum("total") : null;
}

/** A result this poor or worse happens by chance less often than this. */
const UNUSUAL = 0.03;

/**
 * Whether the three levels went clearly worse than usual: how likely as few right answers
 * would be if each came with the player's usual share for its level.
 */
export function offDay(result: WarmupResult, history: WarmupResult[]) {
    let chances = [1];
    let right = 0;
    for (const level of LEVELS) {
        if (!result.scores[level].total) continue;
        const share = usualShare(history, level);
        if (share === null) return false;
        const score = result.scores[level];
        right += score.right;
        for (let i = 0; i < score.total; i++)
            chances = [...chances, 0].map(
                (c, n) => c * (1 - share) + (n ? chances[n - 1] * share : 0),
            );
    }
    return chances.length > 10 && chances.slice(0, right + 1).reduce((a, b) => a + b, 0) < UNUSUAL;
}

/** The five moves of the game where the player goes wrong most often, or null if unknown. */
export function weakestMoves(reports: { report: GameReport; game: Game }[]) {
    const buckets = Array.from({ length: 6 }, () => ({ moves: 0, errors: 0 }));
    for (const { report, game } of reports) {
        const me: Color = game.is_player_white ? "white" : "black";
        const errors = new Set(reviewMistakes(report, me));
        for (const move of report.classified) {
            const bucket = buckets[Math.floor((Math.ceil(move.ply / 2) - 1) / 5)];
            if (move.color !== me || !bucket) continue;
            bucket.moves++;
            if (errors.has(move)) bucket.errors++;
        }
    }
    const rate = (b: (typeof buckets)[number]) => (b.moves < 50 ? 0 : b.errors / b.moves);
    const worst = buckets.reduce((a, b, i) => (rate(b) > rate(buckets[a]) ? i : a), 0);
    return rate(buckets[worst]) ? { from: worst * 5 + 1, to: worst * 5 + 5 } : null;
}

/** An opening of the player's, as played in their own games. */
export interface OpeningLine {
    color: Color;
    /** The most common name among the games that reached its end. */
    name: string | null;
    /** `good`: every sound move the player chose in that position, the line's own included. */
    moves: { uci: string; good: string[]; evaluation?: Reference }[];
}

/** Full moves of an opening line, and the games that must have reached each position. */
const LINE_MOVES = 8;
const LINE_GAMES = 2;

/**
 * The openings the player meets most often with `color`: their usual sound move in each
 * position against the opponents' most common replies. The second one takes the opponents'
 * second choice at the first point where that is common enough.
 */
export function openingLines(
    reports: { report: GameReport; game: Game }[],
    color: Color,
): OpeningLine[] {
    const own = reports.filter(
        ({ report, game }) =>
            game.is_player_white === (color === "white") &&
            // Games from another starting position have no opening in common.
            report.initialFen.startsWith("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w"),
    );
    const common = (moves: ClassifiedMove[]) => {
        const count = new Map<string, number>();
        for (const { uci } of moves) count.set(uci, (count.get(uci) ?? 0) + 1);
        return [...count].sort((a, b) => b[1] - a[1]);
    };
    const build = (start: string[]): OpeningLine => {
        const moves: OpeningLine["moves"] = [];
        let games = own;
        while (moves.length < LINE_MOVES * 2) {
            const ply = moves.length;
            const next = games.flatMap(({ report }) => report.classified[ply] ?? []);
            if (next.length < LINE_GAMES) break;
            const mine = (ply % 2 === 0) === (color === "white");
            const sound = mine ? next.filter((m) => (m.loss ?? 0) < GOOD_LOSS) : next;
            const options = common(sound);
            const uci = start[ply] ?? options[0]?.[0];
            if (!uci) break;
            const reached = games.filter(({ report }) => report.moves[ply] === uci);
            if (reached.length < LINE_GAMES) break;
            const lines = mine
                ? games
                      .map(({ report }) => report.analysis?.[ply]?.best)
                      .filter((lines) => lines?.[0]?.uciMoves[0])
                      .sort((a, b) => b[0].depth - a[0].depth)[0]
                : undefined;
            moves.push({
                uci,
                good: mine ? options.map(([move]) => move) : [],
                evaluation: lines ? reference(lines, color) : undefined,
            });
            games = reached;
        }
        // The line ends on a move of the player's.
        if (moves.length && (moves.length % 2 === 1) !== (color === "white")) moves.pop();
        const names = new Map<string, number>();
        for (const { game } of games) {
            const name = game.opening?.split(":")[0].trim();
            if (name) names.set(name, (names.get(name) ?? 0) + 1);
        }
        const name = [...names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
        return { color, name, moves };
    };
    const main = build([]);
    if (main.moves.length < 3) return [];
    let games = own;
    for (const [ply, { uci }] of main.moves.entries()) {
        const theirs = (ply % 2 === 0) !== (color === "white");
        const second = theirs
            ? common(games.flatMap(({ report }) => report.classified[ply] ?? []))
                  .filter(([move]) => move !== uci)
                  .find(([, n]) => n >= LINE_GAMES)
            : undefined;
        if (second) {
            const other = build([...main.moves.slice(0, ply).map((m) => m.uci), second[0]]);
            if (other.moves.length > ply + 1) return [main, other];
        }
        games = games.filter(({ report }) => report.moves[ply] === uci);
    }
    return [main];
}

/** The order the openings are played in: each color's main line, then the second ones. */
export function openingOrder(white: OpeningLine[], black: OpeningLine[]) {
    return [white[0], black[0], white[1], black[1]].filter((line) => line !== undefined);
}

export type Verdict = "best" | "excellent" | "good" | "wrong" | "unverified";
export interface Reference {
    best: string;
    bestSan: string;
    mate: number | null;
    alternatives: { uci: string; verdict: Verdict }[];
}

export function gradeLoss(loss: number, allowGood: boolean): Verdict {
    if (loss < CLASSIFICATION_CONFIG.excellent) return "excellent";
    return allowGood && loss < GOOD_LOSS ? "good" : "wrong";
}

/** MultiPV scores all refer to the position before the move. */
export function reference(lines: BestMoves[], color: Color): Reference {
    const [first, ...others] = lines;
    const mate = mateIn(first, color);
    const win = winPercent(first.score.value, color);
    return {
        best: first.uciMoves[0],
        bestSan: first.sanMoves[0],
        mate,
        alternatives: others
            .filter((line) => line.uciMoves[0])
            .map((line) => ({
                uci: line.uciMoves[0],
                verdict:
                    mate === null
                        ? gradeLoss(win - winPercent(line.score.value, color), true)
                        : (mateIn(line, color) ?? Infinity) <= mate
                          ? "excellent"
                          : "wrong",
            })),
    };
}

export type Question = Reference & { fen: string; color: Color; level: Level | "opening" };

/** Never infer a refutation solely from the difficulty label. */
export function quickAnswer(p: Question, uci: string, san: string): Verdict | null {
    if (san.endsWith("#")) return same(p.fen, uci, p.best) || p.mate === 1 ? "best" : "excellent";
    if (p.mate === 1) return "wrong";
    if (same(p.fen, uci, p.best)) return "best";
    const match = p.alternatives.find((a) => same(p.fen, uci, a.uci));
    if (!match) return null;
    return match.verdict === "good" && p.level !== "decide" ? "wrong" : match.verdict;
}

/** Whether two moves are the same one, however castling is written. */
function same(fen: string, uci: string, other: string | null) {
    if (uci === other) return true;
    const a = parseUci(uci);
    const b = other ? parseUci(other) : undefined;
    const [pos] = positionFromFen(fen);
    if (!pos || !a || !b || !("from" in a) || !("from" in b)) return false;
    if (a.from !== b.from || !pos.board.king.has(a.from)) return false;
    const side = (m: typeof a) => Math.sign(m.to - m.from);
    const castles = (m: typeof a) =>
        pos.board.getColor(m.to) === pos.turn || Math.abs(m.to - m.from) === 2;
    return castles(a) && castles(b) && side(a) === side(b);
}
