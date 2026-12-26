import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Color, Key } from "@lichess-org/chessground/types";
import { ENGINE_ARROW } from "../styles/boardColors";

/**
 * chess.com-style arrows and square highlights, drawn as chessground
 * `customSvg` auto-shapes. Coordinates are in 1/100 of a square; chessground's
 * custom SVG space starts at the top-left corner of the origin square, so the
 * markup is shifted by (50, 50) to work from the square's centre.
 */

export const ARROW_COLORS = {
    orange: "#FFAA00",
    green: "#9FCF3F",
    red: "#F24C3D",
    blue: "#48C1F9",
    purple: "#B07BD8",
    /** Engine suggestions: chess.com's light blue (drawn at ENGINE_ARROW_OPACITY). */
    sky: ENGINE_ARROW.color,
} as const;

/** Automatic hints and variations use their own palette. */
const BRUSH_COLORS: Record<string, string> = {
    green: ARROW_COLORS.orange,
    red: ARROW_COLORS.red,
    blue: ARROW_COLORS.blue,
    yellow: ARROW_COLORS.green,
    paleGreen: ARROW_COLORS.orange,
    paleRed: ARROW_COLORS.red,
    paleBlue: ARROW_COLORS.blue,
    paleGrey: "#9A9A9A",
    variation: ARROW_COLORS.purple,
};

// Right-drag annotations use the native brush slots. Keep these separate from
// hints, engine analysis and tactics. Tones estimated from the Chess.com demo
// over both square colors, before applying the shared alpha.
const DRAWN_COLORS = {
    green: "#F7A935",
    red: "#E3604A",
    blue: "#6BBCF1",
    yellow: "#A8CD53",
};
export type ArrowWeight = "primary" | "secondary" | "drawn";

const GEOMETRY: Record<
    ArrowWeight,
    {
        body: number;
        head: number;
        headLength: number;
        opacity: number;
        start: number;
        overshoot: number;
    }
> = {
    drawn: { body: 20, head: 50, headLength: 36, opacity: 0.64, start: 36, overshoot: 0 },
    primary: { body: 20, head: 46, headLength: 36, opacity: 0.8, start: 22, overshoot: 14 },
    secondary: { body: 12, head: 30, headLength: 24, opacity: 0.5, start: 22, overshoot: 14 },
};

function keyToCoords(key: Key): [number, number] {
    return [key.charCodeAt(0) - 97, key.charCodeAt(1) - 49];
}

/** Screen delta (in 1/100 squares, y down) from `orig` to `dest` for the board orientation. */
export function screenDelta(orig: Key, dest: Key, orientation: Color): [number, number] {
    const [of, or] = keyToCoords(orig);
    const [df, dr] = keyToCoords(dest);
    const sign = orientation === "white" ? 1 : -1;
    return [(df - of) * 100 * sign, -(dr - or) * 100 * sign];
}

export function isKnightJump(dx: number, dy: number): boolean {
    const ax = Math.abs(Math.round(dx / 100));
    const ay = Math.abs(Math.round(dy / 100));
    return (ax === 1 && ay === 2) || (ax === 2 && ay === 1);
}

const f = (n: number) => Number(n.toFixed(1));

/** SVG markup for a chess.com-style arrow from the origin square to (dx, dy). */
export function arrowSvg(
    dx: number,
    dy: number,
    color: string,
    weight: ArrowWeight = "primary",
    opacity?: number,
): string {
    const g = GEOMETRY[weight];
    const b = g.body / 2;
    const h = g.head / 2;
    let points: [number, number][];
    if (isKnightJump(dx, dy)) {
        // Draw the long leg to the right and turn down, then orient the whole outline.
        const horizontal = Math.abs(dx) > Math.abs(dy);
        const elbow = Math.max(Math.abs(dx), Math.abs(dy));
        const tip = Math.min(Math.abs(dx), Math.abs(dy)) + g.overshoot;
        const neck = tip - g.headLength;
        const outline = [
            [g.start, -b],
            [elbow + b, -b],
            [elbow + b, neck],
            [elbow + h, neck],
            [elbow, tip],
            [elbow - h, neck],
            [elbow - b, neck],
            [elbow - b, b],
            [g.start, b],
        ];
        points = outline.map(([x, y]) => [
            Math.sign(dx) * (horizontal ? x : y),
            Math.sign(dy) * (horizontal ? y : x),
        ]);
    } else {
        const angle = Math.atan2(dy, dx);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const tip = Math.hypot(dx, dy) + g.overshoot;
        const neck = tip - g.headLength;
        points = [
            [g.start, -b],
            [neck, -b],
            [neck, -h],
            [tip, 0],
            [neck, h],
            [neck, b],
            [g.start, b],
        ].map(([x, y]) => [x * cos - y * sin, x * sin + y * cos]);
    }
    // Group opacity can leave a compositing seam in WebKit outside the origin square.
    const coords = points.map(([x, y]) => `${f(50 + x)},${f(50 + y)}`).join(" ");
    return `<polygon points="${coords}" fill="${color}" fill-opacity="${opacity ?? g.opacity}"/>`;
}

/**
 * Full-square highlights by name. The 2D board draws them as classes on chessground's
 * squares (cb-hl-<name>, styled in Chessboard.module.css with these colors): as SVG,
 * WebKit (macOS) sometimes drew a see-through line across the middle of the square.
 */
export const SQUARE_HIGHLIGHTS = {
    red: ["#EC614F", 0.788],
    orange: [ARROW_COLORS.orange, 0.8],
    blue: [ARROW_COLORS.blue, 0.8],
    green: [ARROW_COLORS.green, 0.8],
    grey: ["#9A9A9A", 0.8],
    target: [ARROW_COLORS.orange, 0.5],
} as const satisfies Record<string, readonly [string, number]>;

export type SquareHighlight = keyof typeof SQUARE_HIGHLIGHTS;

/** Full-square highlight (right-click on a square). */
export function squareHighlightSvg(color: string, opacity = 0.8): string {
    const name = (Object.keys(SQUARE_HIGHLIGHTS) as SquareHighlight[]).find(
        (key) => SQUARE_HIGHLIGHTS[key][0] === color && SQUARE_HIGHLIGHTS[key][1] === opacity,
    );
    const tag = name ? ` data-hl="${name}"` : "";
    return `<rect x="0" y="0" width="100" height="100" fill="${color}" opacity="${opacity}"${tag}/>`;
}

/** The named highlight a below-the-pieces shape draws, if it is one. */
export function squareHighlightOf(shape: DrawShape): SquareHighlight | undefined {
    if (!shape.below || !shape.customSvg) return undefined;
    const match = /data-hl="(\w+)"/.exec(shape.customSvg.html);
    return match ? (match[1] as SquareHighlight) : undefined;
}

// Measured sRGB blend on light and dark wood: #EC7A64 and #E16953.
function redSquare(orig: Key): DrawShape {
    return {
        orig,
        below: true,
        customSvg: { html: squareHighlightSvg("#EC614F", 0.788), center: "orig" },
    };
}

export function tacticShapes(
    tactic: { kind: "pin" | "fork"; to: Key; targets: readonly { square: Key }[] },
    orientation: Color,
): DrawShape[] {
    const targets = tactic.kind === "pin" ? [tactic.targets[0]] : tactic.targets;
    return [
        ...targets.map(({ square }) => redSquare(square)),
        ...targets.map(({ square }) =>
            styledArrow(tactic.to, square, orientation, ARROW_COLORS.orange),
        ),
    ];
}

/** Engine arrow colors by engine slot (first engine = chess.com's light blue; user arrows stay orange). */
/** chess.com's engine arrow: rgba(72, 193, 248, 0.64) (measured from Luka's prints). */
export const ENGINE_ARROW_OPACITY = ENGINE_ARROW.opacity;

export const ENGINE_ARROW_COLORS = [
    ARROW_COLORS.sky,
    ARROW_COLORS.green,
    ARROW_COLORS.purple,
    ARROW_COLORS.red,
] as const;

/** Chessground brush slots for right-drag annotations. */
export const DRAWING_BRUSHES = {
    green: { key: "g", color: DRAWN_COLORS.green, opacity: GEOMETRY.drawn.opacity, lineWidth: 10 },
    red: { key: "r", color: DRAWN_COLORS.red, opacity: GEOMETRY.drawn.opacity, lineWidth: 10 },
    blue: { key: "b", color: DRAWN_COLORS.blue, opacity: GEOMETRY.drawn.opacity, lineWidth: 10 },
    yellow: {
        key: "y",
        color: DRAWN_COLORS.yellow,
        opacity: GEOMETRY.drawn.opacity,
        lineWidth: 10,
    },
};

export function brushColor(brush: string | undefined): string {
    return (brush && BRUSH_COLORS[brush]) || ARROW_COLORS.orange;
}

export function styledArrow(
    orig: Key,
    dest: Key,
    orientation: Color,
    color: string,
    weight: ArrowWeight = "primary",
    opacity?: number,
): DrawShape {
    const [dx, dy] = screenDelta(orig, dest, orientation);
    // `dest` is kept (no brush, so chessground draws nothing for it) for de-duplication.
    return {
        orig,
        dest,
        customSvg: { html: arrowSvg(dx, dy, color, weight, opacity), center: "orig" },
    };
}

/**
 * Converts brush arrows/circles into chess.com-style custom SVG shapes.
 * Other shapes (custom SVGs, labels, pieces) pass through unchanged.
 */
export function stylizeShapes(
    shapes: DrawShape[],
    orientation: Color,
    manual = false,
): DrawShape[] {
    const out: DrawShape[] = [];
    const seen = new Set<string>();
    for (const s of shapes) {
        if (!s.brush || s.customSvg || s.piece || s.label) {
            out.push(s);
            continue;
        }
        const key = `${s.orig}-${s.dest ?? ""}-${s.brush}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const color = brushColor(s.brush);
        if (!s.dest || s.dest === s.orig) {
            if (s.brush === "green" || s.brush === "red") {
                out.push(redSquare(s.orig));
                continue;
            }
            out.push({
                orig: s.orig,
                customSvg: { html: squareHighlightSvg(color), center: "orig" },
                below: true,
            });
        } else {
            const brush = manual
                ? DRAWING_BRUSHES[s.brush as keyof typeof DRAWING_BRUSHES]
                : undefined;
            if (brush) {
                out.push(styledArrow(s.orig, s.dest, orientation, brush.color, "drawn"));
                continue;
            }
            const weight: ArrowWeight = s.brush.startsWith("pale") ? "secondary" : "primary";
            out.push(styledArrow(s.orig, s.dest, orientation, color, weight));
        }
    }
    return out;
}
