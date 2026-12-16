import type { Color, Square } from "chessops";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BOARD_BADGE_SIZE, boardBadgeCenter } from "@/components/icons/classification/glyphs";

/** When the video's own badge starts forming in the square's corner (both videos). */
const BADGE_SWITCH_S = 1.08;
import type { Classification } from "@/utils/classification/types";
import { squareToCoordinates } from "@/utils/chessops";
import {
  ANIMATION_FRAME,
  classificationAnimationUrl,
} from "@/utils/packs/classificationAnimations";
import { playSoundEvent } from "@/utils/sound";

/**
 * chess.com's badge animation over the destination square when the current move
 * has one (Brilliant, Great). Positioned in pixels from the measured cg-board
 * (inside `boardRef`), so the video's colored square lands exactly on the
 * destination square at any board size.
 * `onPlayingChange` lets the board hide the static badge while it plays (the last
 * frame is the resting badge).
 */
export function BadgeAnimation({
  classification,
  square,
  orientation,
  nodeKey,
  onPlayingChange,
  boardRef,
}: {
  classification: Classification | null;
  square: Square | undefined;
  orientation: Color;
  nodeKey: string;
  onPlayingChange: (playing: boolean) => void;
  boardRef: RefObject<HTMLDivElement | null>;
}) {
  const url = classification ? classificationAnimationUrl(classification) : undefined;
  const [finished, setFinished] = useState<string | null>(null);
  const playing = !!url && square !== undefined && finished !== nodeKey;
  // Each visit plays again: leaving the move forgets that it finished, so coming
  // back to a Brilliant/Great move (arrows, the move list) replays it.
  useEffect(() => {
    setFinished((f) => (f === nodeKey ? f : null));
  }, [nodeKey]);

  // From BADGE_SWITCH_S on, the video's own (raster) badge forms in the corner:
  // it is masked out of the video and the board's static SVG badge shows through
  // the hole (scaling in), so the icon is the same element until the end.
  const [switched, setSwitched] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    onPlayingChange(playing && !switched);
  }, [playing, switched, onPlayingChange]);

  // The Brilliant cue plays with its animation (navigation skips the move sound).
  useEffect(() => {
    if (classification === "brilliant") playSoundEvent("brilliant", { exact: true, force: true });
  }, [nodeKey, classification]);

  // cg-board's box relative to the positioned container, kept current on resize.
  const [board, setBoard] = useState<{ x: number; y: number; size: number } | null>(null);
  useLayoutEffect(() => {
    const container = boardRef.current;
    const cgBoard = container?.querySelector("cg-board");
    if (!playing || !container || !cgBoard) return;
    const measure = () => {
      const c = container.getBoundingClientRect();
      const b = cgBoard.getBoundingClientRect();
      // Absolute positions start inside the container's border.
      const x = b.left - c.left - container.clientLeft;
      const y = b.top - c.top - container.clientTop;
      setBoard({ x, y, size: b.width });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(cgBoard);
    observer.observe(container);
    return () => observer.disconnect();
  }, [playing, boardRef]);

  useEffect(() => {
    setSwitched(false);
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v && v.currentTime >= BADGE_SWITCH_S) {
        setSwitched(true);
        // Let the static badge scale in (see chessgroundBaseOverride.css).
        const container = boardRef.current;
        if (container) {
          container.dataset.badgeEntering = "";
          window.setTimeout(() => delete container.dataset.badgeEntering, 300);
        }
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, nodeKey, boardRef]);

  if (!playing || square === undefined || !board || !classification) return null;
  const { file, rank } = squareToCoordinates(square, orientation);
  const cell = board.size / 8;
  const scale = cell / ANIMATION_FRAME.square; // board px per video px
  const left = board.x + (file - 1) * cell - ANIMATION_FRAME.squareX * scale;
  const top = board.y + (8 - rank) * cell - ANIMATION_FRAME.squareY * scale;
  // Static badge geometry (glyphs.ts: centre and size in % of the square).
  const badgeSize = (BOARD_BADGE_SIZE / 100) * cell;
  const center = boardBadgeCenter(file - 1, 8 - rank);
  const badgeX = board.x + (file - 1) * cell + (center.x / 100) * cell;
  const badgeY = board.y + (8 - rank) * cell + (center.y / 100) * cell;
  // Hole in the video around its corner badge, in the video element's pixels.
  const holeX = badgeX - left;
  const holeY = badgeY - top;
  const holeR = badgeSize / 2 + 10 * scale;
  const mask = `radial-gradient(circle ${holeR}px at ${holeX}px ${holeY}px, transparent 98%, #000 100%)`;
  return (
    <>
      <video
        key={nodeKey}
        ref={videoRef}
        src={url}
        autoPlay
        muted
        playsInline
        onEnded={() => setFinished(nodeKey)}
        onError={() => setFinished(nodeKey)}
        style={{
          position: "absolute",
          left,
          top,
          width: ANIMATION_FRAME.width * scale,
          height: ANIMATION_FRAME.height * scale,
          objectFit: "fill",
          maxWidth: "none",
          pointerEvents: "none",
          zIndex: 12,
          ...(switched ? { maskImage: mask, WebkitMaskImage: mask } : {}),
        }}
      />
    </>
  );
}
