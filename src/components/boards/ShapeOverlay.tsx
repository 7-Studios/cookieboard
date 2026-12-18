import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Color } from "chessops";
import type { RefObject } from "react";
import { useBoardBox } from "./BoardBadge";

/** Top-left corner of a square on screen, in 1/100 squares. */
function squareOrigin(key: string, orientation: Color): [number, number] {
  const file = key.charCodeAt(0) - 97;
  const rank = key.charCodeAt(1) - 49;
  return orientation === "white" ? [file * 100, (7 - rank) * 100] : [(7 - file) * 100, rank * 100];
}

/**
 * Arrows and other custom shapes drawn over the pieces in one SVG that covers the
 * board. Chessground puts each custom shape in its own 1-square SVG, and WebKit
 * (macOS) sometimes left a see-through line across the part of an arrow that runs
 * outside that square; a single SVG has no such edge.
 */
export function ShapeOverlay({
  shapes,
  orientation,
  containerRef,
}: {
  shapes: DrawShape[];
  orientation: Color;
  containerRef: RefObject<HTMLElement | null>;
}) {
  const visible = shapes.length > 0;
  const board = useBoardBox(containerRef, visible);
  if (!visible || !board) return null;
  const html = shapes
    .map((s) => {
      const [x, y] = squareOrigin(s.orig, orientation);
      return `<g transform="translate(${x},${y})">${s.customSvg!.html}</g>`;
    })
    .join("");
  return (
    <svg
      className="cb-shape-overlay"
      viewBox="0 0 800 800"
      aria-hidden
      style={{
        position: "absolute",
        left: board.x,
        top: board.y,
        width: board.size,
        height: board.size,
        overflow: "visible",
        pointerEvents: "none",
        // Over the pieces like chessground's custom shapes (9), under the badge (10).
        zIndex: 9,
      }}
      // The markup comes from our own shape builders (src/chessground/arrows.ts).
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
