import { describe, expect, it } from "vitest";
import { addSpeedSample, speedKey } from "@/utils/accounts/analysisSettings";

describe("analysis speed stats", () => {
    it("keys by priority and analysis time", () => {
        expect(speedKey("normal", 3000)).toBe("normal:3000");
    });

    it("adds games and fades old samples past 2000 moves", () => {
        let stats = addSpeedSample({}, "normal:3000", 40, 60_000);
        stats = addSpeedSample(stats, "normal:3000", 60, 90_000);
        expect(stats["normal:3000"]).toEqual({ moves: 100, ms: 150_000 });
        stats = addSpeedSample(
            { "low:1000": { moves: 1990, ms: 1_990_000 } },
            "low:1000",
            20,
            40_000,
        );
        expect(stats["low:1000"]).toEqual({ moves: 1015, ms: 1_035_000 });
    });
});
