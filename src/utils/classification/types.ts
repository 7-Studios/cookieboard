import type { Color } from "chessops";
import type { ScoreValue } from "@/bindings";

export const CLASSIFICATIONS = [
    "brilliant",
    "great",
    "best",
    "excellent",
    "good",
    "book",
    "forced",
    "inaccuracy",
    "mistake",
    "miss",
    "blunder",
] as const;

export type Classification = (typeof CLASSIFICATIONS)[number];

export interface ClassifiedMove {
    /** 1-based ply inside the analysed main line. */
    ply: number;
    /** `halfMoves` of the tree node reached by this move. */
    halfMoves: number;
    color: Color;
    uci: string;
    san: string;
    fenBefore: string;
    fenAfter: string;
    classification: Classification | null;
    /** Win% for the mover with best play before the move. */
    winBefore: number | null;
    /** Win% for the mover after the move. */
    winAfter: number | null;
    /** max(0, winBefore - winAfter). */
    loss: number | null;
    /** Lichess-style move accuracy (0–100). */
    accuracy: number | null;
    /** Engine evaluation after the move (white's point of view). */
    scoreAfter: ScoreValue | null;
    bestSan: string | null;
    bestUci: string | null;
}

export type ClassificationCounts = Record<Classification, number>;

export interface PlayerSummary {
    accuracy: number;
    counts: ClassificationCounts;
}

export interface GameClassification {
    moves: ClassifiedMove[];
    white: PlayerSummary;
    black: PlayerSummary;
}

export function emptyCounts(): ClassificationCounts {
    return Object.fromEntries(CLASSIFICATIONS.map((c) => [c, 0])) as ClassificationCounts;
}
