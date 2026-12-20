import type { Color, Square } from "chessops";
import { type RefObject, useEffect, useState } from "react";
import {
  BOARD_BADGE_SIZE,
  boardBadgeCenter,
  boardBadgeShadow,
} from "@/components/icons/classification/glyphs";
import type { Classification } from "@/utils/classification/types";
import { squareToCoordinates } from "@/utils/chessops";
import { classificationBoardIconUrl } from "@/utils/packs/classification";

/**
 * cg-board's box inside `containerRef` (which must be positioned), kept current on
 * resize. Chessground rebuilds cg-board when the board flips (and on return from
 * Explain), so the box follows whichever cg-board is in the container: measuring the
 * old, detached one put the badge in the corner with no size.
 */
export function useBoardBox(containerRef: RefObject<HTMLElement | null>, active: boolean) {
  const [box, setBox] = useState<{ x: number; y: number; size: number } | null>(null);
  useEffect(() => {
    const container = containerRef.current;
    if (!active || !container) return;
    let observed: Element | null = null;
    const resize = new ResizeObserver(() => measure());
    const measure = () => {
      const cgBoard = container.querySelector("cg-board");
      if (cgBoard !== observed) {
        if (observed) resize.unobserve(observed);
        if (cgBoard) resize.observe(cgBoard);
        observed = cgBoard;
      }
      if (!cgBoard) return;
      const c = container.getBoundingClientRect();
      const b = cgBoard.getBoundingClientRect();
      // Absolute positions start inside the container's border.
      setBox((prev) => {
        const next = {
          x: b.left - c.left - container.clientLeft,
          y: b.top - c.top - container.clientTop,
          size: b.width,
        };
        return prev && prev.x === next.x && prev.y === next.y && prev.size === next.size
          ? prev
          : next;
      });
    };
    measure();
    resize.observe(container);
    // A new cg-board (flip, Explain) replaces the old one inside the container.
    const swap = new MutationObserver(() => measure());
    swap.observe(container, { childList: true, subtree: true });
    return () => {
      resize.disconnect();
      swap.disconnect();
    };
  }, [active, containerRef]);
  return box;
}

/**
 * The classification badge on the destination square's top-right corner, as an
 * HTML image over the board. As an SVG shape inside chessground, WebKit (macOS)
 * drew a seam through the half that overflows the square; an image has none.
 * Pointer events pass through to the board.
 */
export function BoardBadge({
  classification,
  analysing = false,
  square,
  orientation,
  containerRef,
}: {
  classification: Classification | null;
  analysing?: boolean;
  square: Square | undefined;
  orientation: Color;
  containerRef: RefObject<HTMLElement | null>;
}) {
  const url = classification ? classificationBoardIconUrl(classification) : undefined;
  const visible = square !== undefined && (!!url || analysing);
  const board = useBoardBox(containerRef, visible);
  if (!visible || !board || square === undefined) return null;

  const { file, rank } = squareToCoordinates(square, orientation);
  const cell = board.size / 8;
  const center = boardBadgeCenter(file - 1, 8 - rank);
  const size = (BOARD_BADGE_SIZE / 100) * cell;
  const style = {
    position: "absolute",
    left: board.x + (file - 1) * cell + (center.x / 100) * cell - size / 2,
    top: board.y + (8 - rank) * cell + (center.y / 100) * cell - size / 2,
    width: size,
    height: size,
    pointerEvents: "none",
    filter: boardBadgeShadow(size),
    // Over the board's pieces and arrows (z-index 9), under a dragged piece (11).
    zIndex: 10,
  } as const;

  if (url) {
    // WebKit can keep painting the previous image while a new src loads.
    return (
      <img key={url} className="cb-board-badge" src={url} alt="" draggable={false} style={style} />
    );
  }
  const r = 49;
  const ring = 34;
  const circumference = 2 * Math.PI * ring;
  return (
    <svg className="cb-board-badge" viewBox="0 0 100 100" style={style} aria-hidden>
      <circle cx="50" cy="50" r={r} fill="#3A3936" fillOpacity="0.92" />
      <circle
        cx="50"
        cy="50"
        r={ring}
        fill="none"
        stroke="#fff"
        strokeOpacity="0.25"
        strokeWidth="12"
      />
      <circle
        cx="50"
        cy="50"
        r={ring}
        fill="none"
        stroke="#fff"
        strokeWidth="12"
        strokeLinecap="round"
        strokeDasharray={`${(circumference * 0.28).toFixed(1)} ${circumference.toFixed(1)}`}
      >
        <animateTransform
          attributeName="transform"
          type="rotate"
          from="0 50 50"
          to="360 50 50"
          dur="0.9s"
          repeatCount="indefinite"
        />
      </circle>
    </svg>
  );
}
