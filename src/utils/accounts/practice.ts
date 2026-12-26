import { atomWithStorage } from "jotai/utils";
import type { Example, Finding } from "./weaknesses";

/** Positions in one practice run, so it can be finished in a sitting. */
export const PRACTICE_SIZE = 20;

/** When each of the player's errors was solved in practice, by `errorKey`. */
export type SolvedErrors = Record<string, number>;
export const solvedErrorsAtom = atomWithStorage<SolvedErrors>("solved-errors", {}, undefined, {
    getOnInit: true,
});

/** Names an error by its game's moves, so it stays solved when the game is analysed again. */
export function errorKey({ game, ply }: Pick<Example, "game" | "ply">) {
    return `${(game.report_hash ?? "").slice(0, 16)}:${ply}`;
}

/**
 * Splits a pool of errors into those still to train, newest games first, and those
 * solved, last solved first. Errors without a known best move can't be trained.
 */
export function practiceProgress(pool: Example[], solved: SolvedErrors) {
    const unique = new Map<string, Example>();
    for (const e of pool) if (e.best) unique.set(errorKey(e), e);
    const pending: Example[] = [];
    const done: Example[] = [];
    for (const [key, e] of unique) (solved[key] === undefined ? pending : done).push(e);
    pending.sort((a, b) => (b.game.at || 0) - (a.game.at || 0) || a.ply - b.ply);
    done.sort((a, b) => solved[errorKey(b)] - solved[errorKey(a)]);
    return { pending, done, total: unique.size };
}

/** Tells one finding from the others, to follow it while games are analysed. */
export function findingId(f: Finding) {
    if (f.kind === "theme") return `theme:${f.theme}`;
    if (f.kind === "opening") return `opening:${f.color}:${f.name}`;
    return f.kind;
}
