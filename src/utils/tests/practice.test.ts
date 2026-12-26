import { expect, test } from "vitest";
import { daysLeft, errorKey, findingId, practiceProgress, solve } from "@/utils/accounts/practice";
import type { Game } from "@/utils/accounts/stats";
import type { Example, Finding } from "@/utils/accounts/weaknesses";

const error = (hash: string, at: number, ply: number, best: string | null = "e2e4") =>
    ({ game: { report_hash: hash, at } as Game, ply, best }) as Example;

test("errors to train come newest game first, and solved ones leave the list", () => {
    const pool = [error("old", 1, 10), error("new", 9, 30), error("new", 9, 12)];
    const before = practiceProgress(pool, {});
    expect(before.pending.map((e) => [e.game.report_hash, e.ply])).toEqual([
        ["new", 12],
        ["new", 30],
        ["old", 10],
    ]);
    const solved = {
        [errorKey(pool[0])]: { hits: 1, last: 100 },
        [errorKey(pool[1])]: { hits: 1, last: 200 },
    };
    const after = practiceProgress(pool, solved, 300);
    expect(after.pending.map((e) => e.ply)).toEqual([12]);
    expect(after.done.map((e) => e.ply)).toEqual([30, 10]);
    expect(after.total).toBe(3);
});

test("a newly analysed game adds its errors without undoing the solved ones", () => {
    const pool = [error("a", 1, 10)];
    const solved = { [errorKey(pool[0])]: { hits: 1, last: 1 } };
    const { pending, done } = practiceProgress([...pool, error("b", 2, 8)], solved, 2);
    expect(pending.map((e) => e.game.report_hash)).toEqual(["b"]);
    expect(done).toHaveLength(1);
});

test("errors without a best move and repeated games are not counted", () => {
    const { total } = practiceProgress(
        [error("a", 1, 10), error("a", 2, 10), error("b", 1, 10, null)],
        {},
    );
    expect(total).toBe(1);
});

test("findings of the same kind keep their own practice", () => {
    const id = (f: object) => findingId(f as Finding);
    expect(id({ kind: "theme", theme: "hanging" })).not.toBe(id({ kind: "theme", theme: "other" }));
    expect(id({ kind: "opening", name: "Italian Game", color: "white" })).not.toBe(
        id({ kind: "opening", name: "Italian Game", color: "black" }),
    );
});

const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();

test("a solved error comes back twice, on its day, and is then learned", () => {
    const first = solve(undefined, true, at(1, 23));
    expect(daysLeft(first, at(1))).toBe(3);
    // Solving it again before its day changes nothing.
    expect(solve(first, true, at(3))).toBe(first);
    expect(daysLeft(first, at(4, 0))).toBe(0);
    const second = solve(first, true, at(4));
    expect(daysLeft(second, at(4))).toBe(7);
    const third = solve(second, true, at(12));
    expect(daysLeft(third, at(30))).toBeNull();
    expect(solve(third, false, at(30))).toBe(third);
    // A wrong move on the way starts the count over.
    expect(solve(second, false, at(12))).toEqual({ hits: 1, last: at(12) });
});

test("reviews due today come before the errors never solved", () => {
    const pool = [error("new", 9, 1), error("due", 1, 1), error("later", 5, 1), error("ok", 4, 1)];
    const progress = practiceProgress(
        pool,
        {
            [errorKey(pool[1])]: { hits: 1, last: at(1) },
            [errorKey(pool[2])]: { hits: 2, last: at(1) },
            [errorKey(pool[3])]: { hits: 3, last: at(1) },
        },
        at(5),
    );
    expect(progress.pending.map((e) => e.game.report_hash)).toEqual(["due", "new"]);
    expect(progress).toMatchObject({ due: 1, learned: 1, reviewing: 2, nextReview: 0, total: 4 });
});
