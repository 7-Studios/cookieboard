import type { Color } from "chessops";
import type { ScoreValue } from "@/bindings";

export const CLASSIFICATIONS = [
    "brilliant",
    "great",
    "best",
    "excellent",
    "good",
    "book",
    "inaccuracy",
    "mistake",
    "miss",
    "blunder",
] as const;

export type Classification = (typeof CLASSIFICATIONS)[number];

/** Short English explanation of each category, shown on hover. */
export const CLASSIFICATION_INFO: Record<Classification, string> = {
    brilliant: "A sound sacrifice that is also the best move or close to it.",
    great: "The only good move: every alternative throws away a lot.",
    best: "The engine's top move.",
    excellent: "Almost as good as the best move.",
    good: "A decent move, a little worse than the best.",
    book: "A known opening move.",
    inaccuracy: "A small slip that gives away part of your advantage.",
    mistake: "A clear error that makes your position worse.",
    miss: "Missed chance: your opponent gave something away (a free piece, a winning tactic) and you didn't take it. Your move doesn't lose anything by itself.",
    blunder: "A serious error: the move itself loses material or the game.",
};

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

/**
 * Reports saved before CookieBoard settled on chess.com's ten categories may
 * contain "forced" (the only legal move); it counts as "best" now.
 */
export function normalizeClassification(c: string | null | undefined): Classification | null {
    if (!c) return null;
    if (c === "forced") return "best";
    return (CLASSIFICATIONS as readonly string[]).includes(c) ? (c as Classification) : null;
}

export function emptyCounts(): ClassificationCounts {
    return Object.fromEntries(CLASSIFICATIONS.map((c) => [c, 0])) as ClassificationCounts;
}

/**
 * Official icon for a PGN/engine NAG when there is no report classification
 * ("!?" has no chess.com equivalent and stays as text).
 */
export function nagClassification(nag: string | null | undefined): Classification | null {
    switch (nag) {
        case "!!":
            return "brilliant";
        case "!":
            return "great";
        case "?!":
            return "inaccuracy";
        case "?":
            return "mistake";
        case "??":
            return "blunder";
        default:
            return null;
    }
}
