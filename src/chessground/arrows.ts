import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Color, Key } from "@lichess-org/chessground/types";
import type { Tactic } from "@/utils/reports/tactics";
import { ENGINE_ARROW } from "@/styles/boardColors";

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

/** Right-click brushes → colors (no modifier = orange, shift/ctrl = red, alt = blue, both = green). */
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

export type ArrowWeight = "primary" | "secondary";

const GEOMETRY: Record<
    ArrowWeight,
    { body: number; head: number; headLength: number; opacity: number }
> = {
    primary: { body: 20, head: 46, headLength: 36, opacity: 0.8 },
    secondary: { body: 12, head: 30, headLength: 24, opacity: 0.5 },
};

/** Distance from the origin centre to where the arrow body starts. */
const START_OFFSET = 22;
/** Distance past the destination centre where the tip ends (still inside the square). */
const TIP_OVERSHOOT = 14;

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

/** Arrow polygon along +x from `start` to `tip`, rotated by `angle` (radians) around (ox, oy). */
function straight(
    ox: number,
    oy: number,
    angle: number,
    start: number,
    tip: number,
    g: (typeof GEOMETRY)[ArrowWeight],
    withHead = true,
): string {
    const neck = withHead ? tip - g.headLength : tip;
    const b = g.body / 2;
    const h = g.head / 2;
    const local: [number, number][] = withHead
        ? [
              [start, -b],
              [neck, -b],
              [neck, -h],
              [tip, 0],
              [neck, h],
              [neck, b],
              [start, b],
          ]
        : [
              [start, -b],
              [tip, -b],
              [tip, b],
              [start, b],
          ];
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return local
        .map(([x, y]) => `${f(ox + x * cos - y * sin)},${f(oy + x * sin + y * cos)}`)
        .join(" ");
}

/** SVG markup for a chess.com-style arrow from the origin square to (dx, dy). */
export function arrowSvg(
    dx: number,
    dy: number,
    color: string,
    weight: ArrowWeight = "primary",
    opacity?: number,
): string {
    const g = { ...GEOMETRY[weight], ...(opacity !== undefined && { opacity }) };
    const polys: string[] = [];
    if (isKnightJump(dx, dy)) {
        // L-shape: long leg first, then a short leg ending in the head.
        const [cx, cy] = Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy];
        const leg1 = Math.hypot(cx, cy);
        const a1 = Math.atan2(cy, cx);
        polys.push(straight(0, 0, a1, START_OFFSET, leg1 + g.body / 2, g, false));
        const a2 = Math.atan2(dy - cy, dx - cx);
        const leg2 = Math.hypot(dx - cx, dy - cy);
        polys.push(straight(cx, cy, a2, g.body / 2, leg2 + TIP_OVERSHOOT, g, true));
    } else {
        const len = Math.hypot(dx, dy);
        polys.push(straight(0, 0, Math.atan2(dy, dx), START_OFFSET, len + TIP_OVERSHOOT, g, true));
    }
    // Opacity on the group so overlapping legs do not get darker at the joint.
    return `<g transform="translate(50 50)" opacity="${g.opacity}" fill="${color}">${polys
        .map((p) => `<polygon points="${p}"/>`)
        .join("")}</g>`;
}

/** Full-square highlight (right-click on a square). */
export function squareHighlightSvg(color: string, opacity = 0.8): string {
    return `<rect x="0" y="0" width="100" height="100" fill="${color}" opacity="${opacity}"/>`;
}

// Measured sRGB blend on light and dark wood: #EC7A64 and #E16953.
function redSquare(orig: Key): DrawShape {
    return {
        orig,
        below: true,
        customSvg: { html: squareHighlightSvg("#EC614F", 0.788), center: "orig" },
    };
}

export function tacticShapes(tactic: Tactic, orientation: Color): DrawShape[] {
    const [front, back] = tactic.targets;
    const shapes = [
        redSquare(front.square),
        redSquare(back.square),
        styledArrow(tactic.from, tactic.to, orientation, ARROW_COLORS.orange),
        styledArrow(tactic.to, front.square, orientation, ARROW_COLORS.orange, "secondary", 0.85),
    ];
    if (tactic.kind === "fork") {
        shapes.push(
            styledArrow(
                tactic.to,
                back.square,
                orientation,
                ARROW_COLORS.orange,
                "secondary",
                0.85,
            ),
        );
    } else {
        // A dashed ray shows the piece behind the blocker without suggesting
        // that the pinned piece can attack its own king.
        const [dx, dy] = screenDelta(front.square, back.square, orientation);
        shapes.push({
            orig: front.square,
            customSvg: {
                center: "orig",
                html: `<line x1="50" y1="50" x2="${50 + dx}" y2="${50 + dy}" stroke="${ARROW_COLORS.orange}" stroke-width="8" stroke-dasharray="14 10" opacity="0.9"/>`,
            },
        });
    }
    return shapes;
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

/** Native brushes restyled so the arrow being drawn already looks like the final one. */
export const DRAWING_BRUSHES = {
    green: { key: "g", color: ARROW_COLORS.orange, opacity: 0.8, lineWidth: 10 },
    red: { key: "r", color: ARROW_COLORS.red, opacity: 0.8, lineWidth: 10 },
    blue: { key: "b", color: ARROW_COLORS.blue, opacity: 0.8, lineWidth: 10 },
    yellow: { key: "y", color: ARROW_COLORS.green, opacity: 0.8, lineWidth: 10 },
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
export function stylizeShapes(shapes: DrawShape[], orientation: Color): DrawShape[] {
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
            const weight: ArrowWeight = s.brush.startsWith("pale") ? "secondary" : "primary";
            out.push(styledArrow(s.orig, s.dest, orientation, color, weight));
        }
    }
    return out;
}
