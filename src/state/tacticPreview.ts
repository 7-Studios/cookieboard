import type { SquareName } from "chessops";
import { atom } from "jotai";
import type { BestMoves } from "@/bindings";
import type { ClassifiedMove } from "@/utils/classification/types";
import type { Tactic } from "@/utils/reports/tactics";

// Transient and scoped by the exact report move, including across open tabs.
export const tacticPreviewAtom = atom<{ move: ClassifiedMove; tactic: Tactic } | null>(null);

/** Position shown on the main board while a move of a report line card is hovered. */
export interface LinePreview {
    move: ClassifiedMove;
    fen: string;
    from: SquareName;
    to: SquareName;
    score: BestMoves["score"];
}
export const linePreviewAtom = atom<LinePreview | null>(null);

/** While the player looks for a better move themself, the board does not show the best one. */
export const hideBestMoveAtom = atom(false);
