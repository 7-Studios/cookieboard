import { commands } from "@/bindings";
import type { Step } from "@/utils/accounts/practiceLines";
import { gradeLoss, quickAnswer, type Question, type Verdict } from "@/utils/accounts/warmup";
import { keepsForcedMate, winPercent } from "@/utils/classification/classify";
import type { LocalEngine } from "@/utils/engines";

/** Engine time per position: the player is waiting, and the report already knows the best move. */
const CHECK_MS = 800;

let runs = 0;

/**
 * Whether a move answers the position. The saved report settles most of them; for the rest the
 * engine compares the position before and after the move. Unknown answers stay unscored.
 */
export async function checkAnswer(
    engine: LocalEngine | null,
    p: Question,
    step: Step,
): Promise<Verdict> {
    const known = quickAnswer(p, step.uci, step.san);
    if (known !== null) return known;
    if (!engine) return "unverified";
    const settings = (engine.settings ?? []).map((s) => ({
        ...s,
        value: s.value?.toString() ?? "",
    }));
    const result = await commands
        .analyzeGame(
            `warmup_${++runs}`,
            engine.path,
            { t: "Time", c: CHECK_MS },
            {
                fen: p.fen,
                moves: [step.uci],
                reversed: false,
                annotateNovelties: false,
                referenceDb: null,
                earlyStop: true,
            },
            settings,
        )
        .catch(() => null);
    if (result?.status !== "ok") return "unverified";
    const [before, after] = result.data.map((a) => a.best[0]?.score.value);
    if (!after) return "unverified";
    if (p.mate !== null) {
        const mate = { type: "mate" as const, value: p.color === "white" ? p.mate : -p.mate };
        return keepsForcedMate(mate, after, p.color) ? "excellent" : "wrong";
    }
    if (!before) return "unverified";
    // Compare both sides at the same search budget, especially further down a variation.
    if (before.type === "mate" && (p.color === "white" ? before.value > 0 : before.value < 0))
        return keepsForcedMate(before, after, p.color) ? "excellent" : "wrong";
    return gradeLoss(
        winPercent(before, p.color) - winPercent(after, p.color),
        p.level === "decide",
    );
}
