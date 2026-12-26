import { useEffect, useState } from "react";
import { commands, type Score } from "@/bindings";
import {
    gradeMove,
    knownAnalysis,
    seedAnalyses,
} from "@/components/panels/analysis/report/gradeMove";
import type { Step } from "@/utils/accounts/practiceLines";
import type { Classification } from "@/utils/classification/types";
import type { LocalEngine } from "@/utils/engines";
import type { GameReport } from "@/utils/reports/format";

export interface FreeLine {
    /** The position the line starts from. */
    from: string;
    steps: Step[];
    /** The move on the board. */
    at: number;
}

interface Grade {
    classification: Classification | null;
    /** The evaluation after the move, once it is graded. */
    score: Score | null;
}

let runCounter = 0;

/**
 * Grades the free move on the board as the review of a game does. `pending` while the engine
 * works on it; moving elsewhere cancels it, and coming back finds the analyses already made.
 */
export function useMoveGrade(
    engine: LocalEngine | null,
    line: FreeLine | null,
    report: GameReport | null | undefined,
): Grade & { pending: boolean } {
    const [done, setDone] = useState<(Grade & { line: FreeLine }) | null>(null);

    useEffect(() => {
        if (!engine || !line) return;
        if (report) seedAnalyses(report);
        const { steps, at, from } = line;
        const fenBefore = (i: number) => steps[i - 1]?.fen ?? from;
        const id = `puzzle_${++runCounter}`;
        let active = true;
        gradeMove({
            engine,
            id,
            grand: at > 0 ? { fen: fenBefore(at - 1), uci: steps[at - 1].uci } : null,
            fen: fenBefore(at),
            move: steps[at],
        })
            .catch(() => null)
            .then((move) => {
                if (!active) return;
                setDone({
                    line,
                    classification: move?.classification ?? null,
                    score: knownAnalysis(steps[at].fen)?.best[0]?.score ?? null,
                });
            });
        return () => {
            active = false;
            commands.cancelAnalysis(id).catch(() => {});
        };
    }, [engine, line, report]);

    if (!line || done?.line !== line)
        return { classification: null, score: null, pending: !!engine && !!line };
    return { classification: done.classification, score: done.score, pending: false };
}
