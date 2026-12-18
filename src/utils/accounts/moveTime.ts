import { CLASSIFICATIONS, type Classification } from "@/utils/classification/types";
import type { Accuracy } from "./accuracy";
import type { Game } from "./stats";
import { lowClock } from "./weaknesses";

/** Upper bounds (seconds) of the think-time buckets; the last one is open. */
export const TIME_BUCKETS = [1, 3, 7, 15, 30, Infinity] as const;
const ERRORS: Classification[] = ["mistake", "miss", "blunder"];
const STRONG: Classification[] = ["brilliant", "great", "best"];

export interface ClassTime {
    count: number;
    /** Average seconds spent, over the moves with a known time. */
    average: number | null;
    median: number | null;
}
export interface BucketStat {
    upTo: number;
    moves: number;
    /** Share of mistakes, misses and blunders. */
    errorRate: number | null;
    /** Share of brilliant, great and best moves. */
    strongRate: number | null;
}
export interface TimeQuality {
    games: number;
    moves: number;
    timed: number;
    average: number | null;
    /** Share of timed moves played under the low-clock threshold. */
    lowClock: number | null;
    classes: Record<Classification, ClassTime>;
    buckets: BucketStat[];
}

/**
 * Seconds the player spent on each of their moves (index = move number - 1).
 * The first move has no earlier clock, so it is null, like any move without clocks.
 */
export function moveTimes(game: Pick<Game, "clocks" | "time_control">) {
    if (!/^\d+(\+\d+)?$/.test(game.time_control)) return game.clocks.map(() => null);
    const inc = Number(game.time_control.split("+")[1] ?? 0);
    return game.clocks.map((after, k) => {
        const before = k ? game.clocks[k - 1] : null;
        if (before == null || after == null) return null;
        const spent = before + inc - after;
        return spent >= 0 ? spent : null;
    });
}

function median(values: number[]) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Time spent per move category for the given games (one time control at a time is meaningful). */
export function timeQuality(games: Game[], scores: Map<string, Accuracy>): TimeQuality {
    const spent = Object.fromEntries(CLASSIFICATIONS.map((c) => [c, [] as number[]])) as Record<
        Classification,
        number[]
    >;
    const counts = Object.fromEntries(CLASSIFICATIONS.map((c) => [c, 0])) as Record<
        Classification,
        number
    >;
    const buckets = TIME_BUCKETS.map((upTo) => ({ upTo, moves: 0, errors: 0, strong: 0 }));
    let used = 0,
        moves = 0,
        timed = 0,
        low = 0,
        total = 0;
    for (const game of games) {
        const classes = game.report_hash
            ? scores.get(game.report_hash)?.patterns?.[game.is_player_white ? "white" : "black"]
                  ?.classes
            : null;
        if (!classes) continue;
        used++;
        const times = moveTimes(game);
        const limit = lowClock(game.time_control);
        for (let k = 0; k < classes.length; k++) {
            const index = Number(classes[k]);
            if (classes[k] === "-" || !Number.isInteger(index)) continue;
            const kind = CLASSIFICATIONS[index];
            if (!kind) continue;
            moves++;
            counts[kind]++;
            const time = times[k];
            if (time == null) continue;
            timed++;
            spent[kind].push(time);
            if (kind === "book") continue;
            total += time;
            const before = game.clocks[k - 1];
            if (limit !== null && before != null && before < limit) low++;
            const bucket = buckets.find((b) => time <= b.upTo)!;
            bucket.moves++;
            if (ERRORS.includes(kind)) bucket.errors++;
            if (STRONG.includes(kind)) bucket.strong++;
        }
    }
    const nonBook = timed - spent.book.length;
    return {
        games: used,
        moves,
        timed,
        average: nonBook ? total / nonBook : null,
        lowClock: nonBook ? low / nonBook : null,
        classes: Object.fromEntries(
            CLASSIFICATIONS.map((c) => [
                c,
                {
                    count: counts[c],
                    average: spent[c].length
                        ? spent[c].reduce((a, b) => a + b, 0) / spent[c].length
                        : null,
                    median: median(spent[c]),
                },
            ]),
        ) as Record<Classification, ClassTime>,
        buckets: buckets.map((b) => ({
            upTo: b.upTo,
            moves: b.moves,
            errorRate: b.moves ? b.errors / b.moves : null,
            strongRate: b.moves ? b.strong / b.moves : null,
        })),
    };
}
