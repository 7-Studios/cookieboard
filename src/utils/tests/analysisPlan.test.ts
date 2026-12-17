import { expect, test } from "vitest";
import { analysisPlan } from "@/utils/accounts/analysisPlan";
import { gameKey } from "@/utils/accounts/retention";
const games = ["new", "second", "third", "old", "favorite"].map((hash, i) => ({
    date: "2026.01.0" + (5 - i),
    hash,
    site: "Chess.com",
    white: "a",
    black: "b",
    line: "",
    time: null,
}));
const source = { key: "a", games, favorites: new Set([gameKey(games[4])]) };
const index = new Map(
    games
        .slice(2)
        .map(({ hash }) => [hash, { hash, created: "", id: "automatic", white: 65, black: 77 }]),
);
const files = games.slice(2).map(({ hash }) => ({ hash, name: "automatic.json.gz", bytes: 32 }));
test("keeps favorites, manual reports and shared lines in another account's recent window", () => {
    const plan = analysisPlan(
        [source, { ...source, key: "b", games: [games[2]] }],
        index,
        [...files, { hash: "second", name: "manual.json", bytes: 30 }],
        1,
    );
    expect(plan.prune).toEqual(["old"]);
    expect(plan.coverage.a).toEqual({ done: 3, total: 5 });
    expect(plan.queue.map((g) => g.hash)).toEqual(["new", "second"]);
});
test("an archived summary counts without a file, restoring favorites after new games", () => {
    const plan = analysisPlan([source], index, [], 1);
    expect(plan.queue.map((g) => g.hash)).toEqual(["new", "second", "favorite"]);
    expect(plan.coverage.a.done).toBe(3);
    expect(analysisPlan([source], index, files, null).prune).toEqual([]);
});
test("the queue runs strictly from the newest game to the oldest, favorites included", () => {
    const reviewed = new Map([
        ["second", index.get("third")!],
        ["favorite", index.get("third")!],
    ]);
    const plan = analysisPlan([source], reviewed, [], null);
    expect(plan.queue.map((g) => g.hash)).toEqual(["new", "second", "third", "old", "favorite"]);
});
test("never prunes details without a committed summary or an identified owner", () => {
    expect(analysisPlan([source], new Map(), files, 0).prune).toEqual([]);
    expect(analysisPlan([], index, files, 0).prune).toEqual([]);
    expect(
        analysisPlan(
            [source],
            index,
            files.map((f) => ({ ...f, name: "manual.json.gz" })),
            0,
        ).prune,
    ).toEqual([]);
});

test("ten thousand games retain 1,000 detailed reports and older favorites without scheduling reanalysis", () => {
    const history = Array.from({ length: 10000 }, (_, i) => ({
        ...games[0],
        hash: String(i),
        site: "https://lichess.org/" + i,
    }));
    const account = { key: "a", games: history, favorites: new Set([gameKey(history[9900])]) };
    const scores = new Map(
        history.map(({ hash }) => [
            hash,
            { hash, id: "automatic", created: "", white: 88, black: 86 },
        ]),
    );
    const all = history.map(({ hash }) => ({ hash, name: "automatic.json.gz", bytes: 20000 }));
    const plan = analysisPlan([account], scores, all, 1000);
    expect(plan.prune.length).toBe(8999);
    expect(plan.prune).not.toContain("9900");
    const remaining = all.filter((f) => plan.protectedHashes.has(f.hash));
    const resumed = analysisPlan([account], scores, remaining, 1000);
    expect(resumed.queue).toHaveLength(0);
    expect(resumed.coverage.a).toEqual({ done: 100, total: 100 });
    expect(resumed.prune).toHaveLength(0);
});

test("coverage and the queue only include the chosen window of recent games", () => {
    const history = Array.from({ length: 103 }, (_, i) => ({
        ...games[0],
        hash: String(i),
        site: "https://lichess.org/" + i,
    }));
    const account = { key: "a", games: history, favorites: new Set([gameKey(history[102])]) };
    const plan = analysisPlan([account], new Map(), [], 1000);
    expect(plan.coverage.a).toEqual({ done: 0, total: 100 });
    expect(plan.queue).toHaveLength(100);
    expect(plan.queue.map((g) => g.hash)).not.toContain("100");
    expect(plan.owners.has("102")).toBe(false);
    expect(plan.protectedHashes.has("102")).toBe(true);
    expect(analysisPlan([account], new Map(), [], 1000, 50).coverage.a.total).toBe(50);
    const all = analysisPlan([account], new Map(), [], 1000, null);
    expect(all.coverage.a.total).toBe(103);
    expect(all.queue).toHaveLength(103);
});
