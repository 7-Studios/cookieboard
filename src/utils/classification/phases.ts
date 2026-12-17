import type { ClassifiedMove } from "./types";

export const GAME_PHASES = ["opening", "middlegame", "endgame"] as const;
export type GamePhase = (typeof GAME_PHASES)[number];

export type PhaseAccuracies = Record<GamePhase, { white: number | null; black: number | null }>;

/**
 * Mean move accuracy per player and game phase. `middlegamePly`/`endgamePly`
 * are 0-based move indexes from `getGamePhases` (null = phase never reached).
 */
/** Phase of a 1-based ply, given the 0-based boundaries from `getGamePhases`. */
export function phaseOfPly(
    ply: number,
    middlegamePly: number | null,
    endgamePly: number | null,
): GamePhase {
    const i = ply - 1;
    if (endgamePly !== null && i >= endgamePly) return "endgame";
    if (middlegamePly !== null && i >= middlegamePly) return "middlegame";
    return "opening";
}

export function phaseAccuracy(
    moves: Pick<ClassifiedMove, "ply" | "color" | "accuracy">[],
    middlegamePly: number | null,
    endgamePly: number | null,
): PhaseAccuracies {
    const phaseOf = (ply: number) => phaseOfPly(ply, middlegamePly, endgamePly);
    const sums: Record<string, { total: number; n: number }> = {};
    for (const m of moves) {
        if (m.accuracy === null) continue;
        const key = `${phaseOf(m.ply)}:${m.color}`;
        sums[key] ??= { total: 0, n: 0 };
        sums[key].total += m.accuracy;
        sums[key].n++;
    }
    const avg = (key: string) => (sums[key] ? sums[key].total / sums[key].n : null);
    return Object.fromEntries(
        GAME_PHASES.map((p) => [p, { white: avg(`${p}:white`), black: avg(`${p}:black`) }]),
    ) as PhaseAccuracies;
}
