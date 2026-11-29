import type { Classification } from "@/utils/classification/types";

/**
 * Original CookieBoard classification marks: a colored disc with a white glyph,
 * drawn on a 24×24 grid. Kept as SVG strings so the same art is used in React
 * and inside chessground's custom SVG overlay.
 */
export const CLASSIFICATION_COLORS: Record<Classification, string> = {
    brilliant: "#26C2A3",
    great: "#5C8BB0",
    best: "#81B64C",
    excellent: "#96BC4B",
    good: "#95B776",
    book: "#A88865",
    forced: "#8E9AA3",
    inaccuracy: "#F7C631",
    mistake: "#FFA459",
    miss: "#FF7769",
    blunder: "#FA412D",
};

const S = 'stroke="#fff" stroke-linecap="round" stroke-linejoin="round" fill="none"';

// Glyph parts centered on (0, 0), spanning roughly y ∈ [-6, 7].
const bang = `<path d="M0 -5.6V1.6" ${S} stroke-width="3"/><circle cx="0" cy="5.4" r="1.75" fill="#fff"/>`;
const question = `<path d="M-3.1 -2.9a3.2 3.2 0 1 1 4.4 2.9c-.9 .4 -1.3 1 -1.3 1.9v.6" ${S} stroke-width="2.7"/><circle cx="0" cy="5.4" r="1.75" fill="#fff"/>`;

const at = (x: number, scale: number, part: string) =>
    `<g transform="translate(${x} 12) scale(${scale})">${part}</g>`;

const GLYPHS: Record<Classification, string> = {
    brilliant: at(8.6, 0.9, bang) + at(15.4, 0.9, bang),
    great: at(12, 1, bang),
    best: '<path d="M12 4.8l2.1 4.4 4.8.6-3.5 3.3.9 4.8L12 15.6l-4.3 2.3.9-4.8-3.5-3.3 4.8-.6z" fill="#fff"/>',
    excellent:
        '<path d="M6.2 11h2.7v7.2H6.2z" fill="#fff"/><path d="M10.3 18.2v-7.3l2.9-4.8c.4-.7 1.5-.6 1.8.2.2.4.2.8.1 1.2l-.8 2.6h3.1c1 0 1.8 1 1.5 2l-1.1 4.5c-.2.9-1 1.6-2 1.6z" fill="#fff"/>',
    good: `<path d="M7 12.4l3.4 3.4 6.6-7" ${S} stroke-width="2.8"/>`,
    book: '<path d="M5.6 7.6c2.2-.9 4.4-.8 6.4.6 2-1.4 4.2-1.5 6.4-.6v9.4c-2.2-.9-4.4-.8-6.4.6-2-1.4-4.2-1.5-6.4-.6z" fill="#fff"/><path d="M12 8.4v9" stroke="#A88865" stroke-width="1.3"/>',
    forced: `<path d="M6.8 12h9.4M12.8 8.3l3.7 3.7-3.7 3.7" ${S} stroke-width="2.6"/>`,
    inaccuracy: at(8.8, 0.88, question) + at(15.6, 0.88, bang),
    mistake: at(12, 1, question),
    miss: `<path d="M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6" ${S} stroke-width="2.8"/>`,
    blunder: at(8.4, 0.88, question) + at(15.6, 0.88, question),
};

/** Inner SVG markup (24×24 user space) for a classification mark. */
export function classificationSvgContent(classification: Classification): string {
    const color = CLASSIFICATION_COLORS[classification];
    return `<circle cx="12" cy="12" r="11.2" fill="${color}"/><circle cx="12" cy="12" r="11.2" fill="none" stroke="rgba(0,0,0,0.18)" stroke-width="0.8"/>${GLYPHS[classification]}`;
}

/** Overlay for chessground's `customSvg` (100×100 square, icon in the top-right corner). */
export function classificationBoardSvg(classification: Classification): string {
    return `<g transform="translate(64 -4) scale(1.6)" class="cb-classification-mark">${classificationSvgContent(classification)}</g>`;
}
