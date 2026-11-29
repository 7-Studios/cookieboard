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

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/**
 * Overlay for chessground's `customSvg` (100×100 square): the icon in the top-right
 * corner of the destination square, like chess.com.
 */
export function classificationBoardSvg(classification: Classification): string {
    const url = classificationIconUrl(classification);
    if (!url) return "";
    return `<g class="cb-classification-mark"><image href="${escapeAttr(url)}" x="64" y="-6" width="40" height="40"/></g>`;
}
