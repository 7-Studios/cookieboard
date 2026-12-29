import { expect, test } from "vitest";
import { moveTimes, timeQuality } from "@/utils/accounts/moveTime";
import type { Game } from "@/utils/accounts/stats";
import type { Accuracy } from "@/utils/accounts/accuracy";

const game = (classes: string, clocks: (number | null)[], white = true) =>
    ({
        report_hash: "h" + classes,
        is_player_white: white,
        clocks,
        time_control: "180+2",
        speed: "blitz",
    }) as unknown as Game;
const score = (g: Game, classes: string): [string, Accuracy] => [
    g.report_hash!,
    {
        white: 80,
        black: 80,
        patterns: {
            white: { classes } as never,
            black: { classes } as never,
            phases: null,
            classifier: 2,
        },
    },
];

test("move times add the increment and skip the first move", () => {
    expect(moveTimes({ clocks: [180, 175, 170.5, null, 160], time_control: "180+2" })).toEqual([
        null,
        7,
        6.5,
        null,
        null,
    ]);
});

test("time per category and errors by think time", () => {
    // 5 = book, 2 = best, 9 = blunder.
    const a = game("5229", [181, 170, 160, 160]);
    const stats = timeQuality([a], new Map([score(a, "5229")]));
    expect(stats.games).toBe(1);
    expect(stats.classes.best.count).toBe(2);
    // Move 2: 181 + 2 - 170 = 13 s; move 3: 170 + 2 - 160 = 12 s.
    expect(stats.classes.best.average).toBe(12.5);
    // Move 4: 160 + 2 - 160 = 2 s.
    expect(stats.classes.blunder.average).toBe(2);
    expect(stats.buckets.find((b) => b.upTo === 3)!.errorRate).toBe(1);
    expect(stats.buckets.find((b) => b.upTo === 15)!.strongRate).toBe(1);
});
