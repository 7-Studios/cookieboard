import type { Classification } from "@/utils/classification/types";
import { classificationBoardIconUrl } from "@/utils/packs/classification";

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

const BOARD_BADGE_SHADOW = { offset: 0.023, blur: 0.008, color: "#0005" } as const;

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/** A 98%-wide SVG circle takes up about 38% of the destination square. */
export const BOARD_BADGE_SIZE = 39;
/**
 * Where the badge's center sits, in 1/100 of a square: practically on the
 * square's top-right corner, 6% in from the right and 5% down from the top.
 */
export const BOARD_BADGE_CENTER = { x: 94, y: 5 } as const;

/**
 * The badge's center for a square at column `col` (0 = left) and row `row`
 * (0 = top) as the board is shown. On the top row and the right column it moves
 * inside the square so it isn't cut off at the board's edge.
 */
export function boardBadgeCenter(col: number, row: number): { x: number; y: number } {
    const inside = BOARD_BADGE_SIZE / 2 + 1;
    return {
        x: col === 7 ? 100 - inside : BOARD_BADGE_CENTER.x,
        y: row === 0 ? inside : BOARD_BADGE_CENTER.y,
    };
}

/** Whether the badge of that square sits inside it instead of on its corner. */
export function boardBadgeMovesInside(col: number, row: number): boolean {
    return col === 7 || row === 0;
}

export function boardBadgeShadow(size: number): string {
    const { offset, blur, color } = BOARD_BADGE_SHADOW;
    return `drop-shadow(0 ${size * offset}px ${size * blur}px ${color})`;
}

/**
 * Overlay for chessground's `customSvg`, drawn in the square's 100×100 space so it
 * scales with the board: the icon in the top-right corner of the destination
 * square, slightly outside it, over the piece, with a soft shadow.
 */
export function classificationBoardSvg(classification: Classification): string {
    const url = classificationBoardIconUrl(classification);
    if (!url) return "";
    const x = BOARD_BADGE_CENTER.x - BOARD_BADGE_SIZE / 2;
    const y = BOARD_BADGE_CENTER.y - BOARD_BADGE_SIZE / 2;
    const shadow = boardBadgeShadow(BOARD_BADGE_SIZE);
    return `<image class="cb-classification-mark" href="${escapeAttr(url)}" x="${x}" y="${y}" width="${BOARD_BADGE_SIZE}" height="${BOARD_BADGE_SIZE}" style="filter:${shadow}"/>`;
}

/**
 * Spinner in the badge spot (top-right corner of the square), shown while a move
 * is classified live; same size as the classification badge, neutral colors.
 */
export function analysingBoardSvg(): string {
    const cx = BOARD_BADGE_CENTER.x;
    const cy = BOARD_BADGE_CENTER.y;
    const r = BOARD_BADGE_SIZE / 2 - 1;
    const ring = r - 6;
    const circumference = 2 * Math.PI * ring;
    return (
        `<g class="cb-classification-analysing">` +
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#3A3936" fill-opacity="0.92"/>` +
        `<circle cx="${cx}" cy="${cy}" r="${ring}" fill="none" stroke="#ffffff" stroke-opacity="0.25" stroke-width="5"/>` +
        `<circle cx="${cx}" cy="${cy}" r="${ring}" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" ` +
        `stroke-dasharray="${(circumference * 0.28).toFixed(1)} ${circumference.toFixed(1)}">` +
        `<animateTransform attributeName="transform" type="rotate" from="0 ${cx} ${cy}" to="360 ${cx} ${cy}" dur="0.9s" repeatCount="indefinite"/>` +
        `</circle></g>`
    );
}

/**
 * Keeps a board badge above every other shape. Chessground paints shapes in
 * DOM order and keeps the elements it already drew, so an arrow added after
 * the badge would cover it. Tagging the badge with the other shapes changes
 * its hash whenever they change, so it is drawn again, last, on top.
 */
export function badgeOnTop(
    html: string,
    others: { orig: string; dest?: string; customSvg?: { html: string } }[],
): string {
    const tag = others
        .map((s) => `${s.orig}${s.dest ?? ""}${s.customSvg ? s.customSvg.html.length : ""}`)
        .join(",");
    return tag ? `${html}<!--${tag}-->` : html;
}
