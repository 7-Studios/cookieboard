import { commands } from "@/bindings";
import type { Step } from "@/utils/accounts/practiceLines";
import { GOOD_LOSS, quickAnswer, type WarmupPosition } from "@/utils/accounts/warmup";
import { keepsForcedMate, winPercent } from "@/utils/classification/classify";
import type { LocalEngine } from "@/utils/engines";

/** Engine time per position: the player is waiting, and the report already knows the best move. */
const CHECK_MS = 800;

let runs = 0;

/**
 * Whether a move answers the position. The saved report settles most of them; for the rest the
 * engine compares the position before and after the move. Without an engine only the moves of
 * the report count.
 */
export async function checkAnswer(
    engine: LocalEngine | null,
    p: WarmupPosition,
    step: Step,
): Promise<boolean> {
    const known = quickAnswer(p, step.uci, step.san);
    if (known !== null) return known;
    if (!engine) return false;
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
    if (result?.status !== "ok") return false;
    const [before, after] = result.data.map((a) => a.best[0]?.score.value);
    if (!after) return false;
    if (p.mate !== null) {
        const mate = { type: "mate" as const, value: p.color === "white" ? p.mate : -p.mate };
        return keepsForcedMate(mate, after, p.color);
    }
    // The short search and the report may differ a little: the player gets the benefit.
    const start = Math.min(p.win, before ? winPercent(before, p.color) : p.win);
    return start - winPercent(after, p.color) < GOOD_LOSS;
}
