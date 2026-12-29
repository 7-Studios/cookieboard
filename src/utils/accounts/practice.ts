import { atomWithStorage } from "jotai/utils";
import type { Example, Finding } from "./weaknesses";

/** Positions in one practice run, so it can be finished in a sitting. */
export const PRACTICE_SIZE = 20;

/** Days until a solved error is asked again, by how many times it was solved. */
const REVIEW_DAYS = [3, 7];
/** Solved this many times, each on its day, an error is learned and not asked again. */
export const LEARNED_HITS = REVIEW_DAYS.length + 1;

/** Times an error was solved in a row, and when it last was. None after missing it in the warm-up. */
export interface Review {
    hits: number;
    last: number;
}
/** The player's solved errors, by `errorKey`. Those whose answer was seen are not here. */
export type Reviews = Record<string, Review>;
export const reviewsAtom = atomWithStorage<Reviews>("practice-reviews", {}, undefined, {
    getOnInit: true,
});

const day = (time: number) => {
    const date = new Date(time);
    // Whole days on the player's calendar, whatever the hour or daylight saving.
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
};

/** Days until the error is asked again: 0 when it is due, null once learned. */
export function daysLeft({ hits, last }: Review, now = Date.now()) {
    if (hits >= LEARNED_HITS) return null;
    if (hits === 0) return 0;
    return Math.max(0, day(last) + REVIEW_DAYS[hits - 1] - day(now));
}

/**
 * The review after solving an error. Only solving it on its day counts as another time;
 * `clean` is off after a wrong move or the answer, and the count starts over.
 */
export function solve(review: Review | undefined, clean: boolean, now = Date.now()): Review {
    if (!review) return { hits: 1, last: now };
    if (daysLeft(review, now) !== 0) return review;
    return { hits: clean ? review.hits + 1 : 1, last: now };
}

/** Names an error by its game's moves, so it stays solved when the game is analysed again. */
export function errorKey({ game, ply }: Pick<Example, "game" | "ply">) {
    return `${(game.report_hash ?? "").slice(0, 16)}:${ply}`;
}

/**
 * Sorts a pool of errors by what is left to do. `pending`: reviews due today, the longest
 * waiting first, then errors never solved, newest games first. `done`: the other solved
 * ones, last solved first. Errors without a known best move can't be trained.
 */
export function practiceProgress(pool: Example[], reviews: Reviews, now = Date.now()) {
    const unique = new Map<string, Example>();
    for (const e of pool) if (e.best) unique.set(errorKey(e), e);
    const due: Example[] = [];
    const fresh: Example[] = [];
    const done: Example[] = [];
    let learned = 0;
    let nextReview: number | null = null;
    for (const [key, e] of unique) {
        const review = reviews[key];
        const days = review && daysLeft(review, now);
        if (days === undefined) fresh.push(e);
        else if (days === 0) due.push(e);
        else {
            done.push(e);
            if (days === null) learned++;
            else nextReview = Math.min(nextReview ?? days, days);
        }
    }
    const last = (e: Example) => reviews[errorKey(e)].last;
    due.sort((a, b) => last(a) - last(b));
    fresh.sort((a, b) => (b.game.at || 0) - (a.game.at || 0) || a.ply - b.ply);
    done.sort((a, b) => last(b) - last(a));
    return {
        pending: [...due, ...fresh],
        due: due.length,
        done,
        learned,
        /** Solved at least once and still to be reviewed. */
        reviewing: due.length + done.length - learned,
        /** Days until the next review, when none is due. */
        nextReview: due.length ? 0 : nextReview,
        total: unique.size,
    };
}

/** Tells one finding from the others, to follow it while games are analysed. */
export function findingId(f: Finding) {
    if (f.kind === "theme") return `theme:${f.theme}`;
    if (f.kind === "opening") return `opening:${f.color}:${f.name}`;
    return f.kind;
}
