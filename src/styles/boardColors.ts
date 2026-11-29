import type { Classification } from "@/utils/classification/types";

/**
 * Board overlay colors in one place (chess.com look). Simple translucent overlays:
 * a light square ends up lighter and a dark square darker in the same hue.
 * Values marked "measured" were solved from Luka's chess.com prints (light square
 * #EDD6B0, dark #B88762); the rest use the official icon color at 0.5.
 * `square.selected` in global.css mirrors SELECTED_SQUARE.
 */

/** Selected piece and last move without a report classification (measured). */
export const SELECTED_SQUARE = "rgba(255, 255, 52, 0.5)";
export const LAST_MOVE_DEFAULT = SELECTED_SQUARE;

/** Last move of a report-classified move. */
export const CLASSIFICATION_SQUARE: Record<Classification, string> = {
    brilliant: "rgba(38, 194, 163, 0.5)",
    great: "rgba(115, 156, 192, 0.5)", // measured (light square)
    best: "rgba(129, 182, 76, 0.5)", // measured
    excellent: "rgba(129, 182, 76, 0.5)", // measured (same as best)
    good: "rgba(149, 183, 118, 0.5)", // measured
    book: "rgba(168, 136, 101, 0.5)",
    inaccuracy: "rgba(247, 198, 49, 0.5)",
    mistake: "rgba(255, 164, 89, 0.5)",
    miss: "rgba(255, 119, 105, 0.5)", // measured
    blunder: "rgba(250, 65, 45, 0.5)",
};

/** Engine suggestion arrow: rgba(72, 193, 248, 0.64) (measured). */
export const ENGINE_ARROW = { color: "#48C1F8", opacity: 0.64 } as const;
