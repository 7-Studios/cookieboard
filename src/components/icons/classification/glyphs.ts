import type { Classification } from "@/utils/classification/types";
import { CLASSIFICATION_SQUARE, LAST_MOVE_DEFAULT } from "@/styles/boardColors";
import { classificationIconUrl } from "@/utils/packs/classification";

/**
 * Category colors, sampled from chess.com's Game Review icons, used for labels and
 * counts next to the icons. The icons themselves come from the classification icon
 * pack (src/utils/packs/classification.ts).
 */
export const CLASSIFICATION_COLORS: Record<Classification, string> = {
    brilliant: "#1BADA6",
    great: "#5C8BB0",
    best: "#96BC4B",
    excellent: "#96BC4B",
    good: "#96AF8B",
    book: "#A88865",
    inaccuracy: "#F7C045",
    mistake: "#E58F2A",
    miss: "#EE6B55",
    blunder: "#CA3431",
};

/** Last move without a report classification (see src/styles/boardColors.ts). */
export const LAST_MOVE_COLOR = LAST_MOVE_DEFAULT;

/** Translucent last-move overlay for a classified move (src/styles/boardColors.ts). */
export function classificationSquareColor(classification: Classification): string {
    return CLASSIFICATION_SQUARE[classification];
}

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/** Badge diameter, in 1/100 of a square (measured on chess.com: 38–40%). */
export const BOARD_BADGE_SIZE = 39;
/**
 * Where the badge's center sits, in 1/100 of a square: practically on the
 * square's top-right corner, 5% inside, so about half the badge is outside.
 */
export const BOARD_BADGE_CENTER = { x: 95, y: 5 } as const;

/**
 * Overlay for chessground's `customSvg`, drawn in the square's 100×100 space so it
 * scales with the board: the icon in the top-right corner of the destination
 * square, slightly outside it, over the piece, with a soft shadow.
 */
export function classificationBoardSvg(classification: Classification): string {
    const url = classificationIconUrl(classification);
    if (!url) return "";
    const x = BOARD_BADGE_CENTER.x - BOARD_BADGE_SIZE / 2;
    const y = BOARD_BADGE_CENTER.y - BOARD_BADGE_SIZE / 2;
    return (
        `<defs><filter id="cb-badge-shadow" x="-30%" y="-30%" width="160%" height="170%">` +
        `<feDropShadow dx="0" dy="1.2" stdDeviation="1.2" flood-color="#000" flood-opacity="0.35"/>` +
        `</filter></defs>` +
        `<g class="cb-classification-mark" filter="url(#cb-badge-shadow)">` +
        `<image href="${escapeAttr(url)}" x="${x}" y="${y}" width="${BOARD_BADGE_SIZE}" height="${BOARD_BADGE_SIZE}"/></g>`
    );
}
