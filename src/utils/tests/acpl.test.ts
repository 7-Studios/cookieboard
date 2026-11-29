import { expect, test } from "vitest";
import { averageCentipawnLoss } from "@/utils/classification/acpl";

const cp = (value: number) => ({ type: "cp" as const, value });
const mate = (value: number) => ({ type: "mate" as const, value });

test("average centipawn loss per side", () => {
    // 1. e4 (+30 -> +20: white loses 10) e5 (+20 -> +80: black loses 60)
    // 2. Nf3 (+80 -> +90: no loss) Nc6 (+90 -> +90)
    const acpl = averageCentipawnLoss(
        [cp(30), cp(20), cp(80), cp(90), cp(90)],
        ["white", "black", "white", "black"],
    );
    expect(acpl.white).toBe(5);
    expect(acpl.black).toBe(30);
});

test("mates are capped and missing scores are skipped", () => {
    const acpl = averageCentipawnLoss([mate(3), cp(0), null], ["white", "black"]);
    expect(acpl.white).toBe(1000);
    expect(acpl.black).toBe(0);
});
