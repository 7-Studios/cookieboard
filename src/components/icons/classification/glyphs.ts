import type { Classification } from "@/utils/classification/types";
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

/** Default last-move highlight (no classification): uniform yellow, like chess.com. */
export const LAST_MOVE_COLOR = "#F3E77B";

/** Opaque mix of two #RRGGBB colors (`t` = share of `a`). */
function mixHex(a: string, b: string, t: number): string {
    const ch = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
    const out = [0, 1, 2].map((i) => Math.round(ch(a, i) * t + ch(b, i) * (1 - t)));
    return `#${out
        .map((v) => v.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()}`;
}

/**
 * Last-move square color for a classified move: the icon color lightened (70% color,
 * 30% white) and opaque, so the origin and destination squares look the same whether
 * they are light or dark.
 */
export function classificationSquareColor(classification: Classification): string {
    return mixHex(CLASSIFICATION_COLORS[classification], "#FFFFFF", 0.7);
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
