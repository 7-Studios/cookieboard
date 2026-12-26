import type { Config } from "@lichess-org/chessground/config";
import type { DrawBrushes, DrawShape } from "@lichess-org/chessground/draw";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { snapArrowsAtom } from "@/state/atoms";
import { DRAWING_BRUSHES, stylizeShapes } from "./arrows";

/**
 * Right-click arrows and highlights for boards that do not keep them on a move themselves
 * (no `drawable.onChange`). Chessground's own drawings cannot be used: its layers are hidden
 * in favor of the chess.com-style ones, and every update with a position empties its list.
 * They last until the position changes or the board is left-clicked.
 */
export function useDrawings({ drawable, fen, orientation = "white" }: Config): {
    drawable: Config["drawable"];
    clearDrawings: (() => void) | undefined;
} {
    const [drawn, setDrawn] = useState<{ fen?: string; shapes: DrawShape[] }>({ shapes: [] });
    const snapArrows = useAtomValue(snapArrowsAtom);
    if (!drawable?.enabled || drawable.onChange) return { drawable, clearDrawings: undefined };

    const own = drawn.fen === fen ? drawn.shapes : [];
    return {
        drawable: {
            ...drawable,
            defaultSnapToValidMove: snapArrows,
            brushes: DRAWING_BRUSHES as unknown as DrawBrushes,
            autoShapes: [
                ...stylizeShapes(own, orientation, true),
                ...stylizeShapes(drawable.autoShapes ?? [], orientation),
            ],
            // Kept empty, so each change carries only the shape just drawn.
            shapes: [],
            onChange: (shapes) => {
                const shape = shapes.at(-1);
                if (!shape) return;
                // Drawing the same shape again removes it.
                const others = own.filter((s) => s.orig !== shape.orig || s.dest !== shape.dest);
                setDrawn({
                    fen,
                    shapes: own.some(
                        (s) =>
                            s.orig === shape.orig &&
                            s.dest === shape.dest &&
                            s.brush === shape.brush,
                    )
                        ? others
                        : [...others, shape],
                });
            },
        },
        clearDrawings: own.length > 0 ? () => setDrawn({ shapes: [] }) : undefined,
    };
}
