import { parseUci } from "chessops";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Color, Key } from "@lichess-org/chessground/types";
import type { BestMoves } from "@/bindings";
import {
    ARROW_COLORS,
    ENGINE_ARROW_COLORS,
    ENGINE_ARROW_OPACITY,
    squareHighlightSvg,
    styledArrow,
} from "@/chessground/arrows";
import { strategicHint } from "@/utils/hints";
import { describeBest } from "@/utils/reports/coach";

export type HintLevel = 1 | 2 | 3;
export interface ActiveHint {
    level: HintLevel;
    /** Null while the engine is still looking at the position. */
    text: string | null;
    reason: string | null;
}

/**
 * Hints for one position: an idea, then the piece, then the move. They belong to that position
 * alone, so any move or takeback leaves them behind.
 */
export function useHints(
    fen: string,
    line: BestMoves | null,
    orientation: Color,
    ply: number,
    allowed: boolean,
) {
    const { t } = useTranslation();
    const [asked, setAsked] = useState<{ fen: string; level: HintLevel } | null>(null);
    // Coming back to a position starts over: no old hint returns with it.
    if (asked && asked.fen !== fen) setAsked(null);
    // The first steady line is kept, so the three hints are always about the same move.
    const [pinned, setPinned] = useState<{ fen: string; line: BestMoves } | null>(null);
    const level = allowed && asked?.fen === fen ? asked.level : null;
    useEffect(() => {
        if (level && line && pinned?.fen !== fen) setPinned({ fen, line });
    }, [level, line, pinned, fen]);
    const best = level && pinned?.fen === fen ? pinned.line : null;

    const uci = best?.uciMoves[0];
    const move = uci ? parseUci(uci) : undefined;
    const shapes: DrawShape[] = [];
    let hint: ActiveHint | null = null;
    if (level) {
        hint = { level, text: null, reason: null };
        if (best && uci && move && "from" in move) {
            const from = uci.slice(0, 2) as Key;
            if (level === 1) hint.text = t("Prep.Hint." + strategicHint(fen, best));
            else if (level === 2) {
                hint.text = t("Prep.Hint.PieceText", { square: from });
                shapes.push({
                    orig: from,
                    below: true,
                    customSvg: {
                        html: squareHighlightSvg(ARROW_COLORS.orange, 0.5),
                        center: "orig",
                    },
                });
            } else {
                hint.text = t("Prep.Hint.MoveText", { san: best.sanMoves[0] });
                hint.reason = describeBest(fen, best.uciMoves, ply, t);
                shapes.push(
                    styledArrow(
                        from,
                        uci.slice(2, 4) as Key,
                        orientation,
                        ENGINE_ARROW_COLORS[0],
                        "primary",
                        ENGINE_ARROW_OPACITY,
                    ),
                );
            }
        }
    }
    return {
        hint,
        shapes,
        ask: () => setAsked({ fen, level: level ? (Math.min(3, level + 1) as HintLevel) : 1 }),
        close: () => setAsked(null),
    };
}
