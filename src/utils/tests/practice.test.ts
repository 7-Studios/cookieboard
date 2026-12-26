import { expect, test } from "vitest";
import { errorKey, findingId, practiceProgress } from "@/utils/accounts/practice";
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
    const solved = { [errorKey(pool[0])]: 100, [errorKey(pool[1])]: 200 };
    const after = practiceProgress(pool, solved);
    expect(after.pending.map((e) => e.ply)).toEqual([12]);
    expect(after.done.map((e) => e.ply)).toEqual([30, 10]);
    expect(after.total).toBe(3);
});

test("a newly analysed game adds its errors without undoing the solved ones", () => {
    const pool = [error("a", 1, 10)];
    const solved = { [errorKey(pool[0])]: 1 };
    const { pending, done } = practiceProgress([...pool, error("b", 2, 8)], solved);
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
