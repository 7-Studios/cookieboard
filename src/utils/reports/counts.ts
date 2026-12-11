import {
    type Classification,
    type ClassificationCounts,
    CLASSIFICATIONS,
} from "@/utils/classification/types";

/** Side played by `player` in a game (case-insensitive), or null if neither. */
export function playerSide(
    game: { white: string; black: string },
    player: string | null | undefined,
): "white" | "black" | null {
    if (!player) return null;
    const p = player.toLowerCase();
    if (game.white.toLowerCase() === p) return "white";
    if (game.black.toLowerCase() === p) return "black";
    return null;
}

/** Categories with at least one move, in chess.com Game Review order. */
export function nonZeroCounts(
    counts: ClassificationCounts,
): { classification: Classification; count: number }[] {
    return CLASSIFICATIONS.filter((c) => (counts[c] ?? 0) > 0).map((c) => ({
        classification: c,
        count: counts[c],
    }));
}
