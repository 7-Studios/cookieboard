import { useBoardBox } from "./BoardBadge";
import type { Color, Square } from "chessops";
import { type RefObject, useEffect, useRef, useState } from "react";
import {
  BOARD_BADGE_SIZE,
  boardBadgeCenter,
  boardBadgeMovesInside,
} from "@/components/icons/classification/glyphs";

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
  // it is masked out of the video and the board's static badge shows through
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

  const board = useBoardBox(boardRef, playing);
  const cellAt = square === undefined ? null : squareToCoordinates(square, orientation);
  const edge = !!cellAt && boardBadgeMovesInside(cellAt.file - 1, 8 - cellAt.rank);

  useEffect(() => {
    setSwitched(false);
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v && v.currentTime >= BADGE_SWITCH_S) {
        // On the top row and the right column the static badge moves inside the square,
        // away from the video's own badge: the clip ends here, or both would show.
        if (edge) setFinished(nodeKey);
        else setSwitched(true);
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
  }, [playing, nodeKey, boardRef, edge]);

  if (!playing || !cellAt || !board || !classification) return null;
  const { file, rank } = cellAt;
  const cell = board.size / 8;
  // Anchor the video at the square, then scale its native frame in one transform.
  // WebView2 rounds a resized video's position and dimensions independently.
  const frame = ANIMATION_FRAME;
  const scale = cell / frame.square;
  const left = board.x + (file - 1) * cell;
  const top = board.y + (8 - rank) * cell;
  // The mask is applied before the transform, in native video pixels.
  const center = boardBadgeCenter(file - 1, 8 - rank);
  const holeX = frame.squareX + (center.x / 100) * frame.square;
  const holeY = frame.squareY + (center.y / 100) * frame.square;
  const holeR = (BOARD_BADGE_SIZE / 200) * frame.square + 10;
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
          width: frame.width,
          height: frame.height,
          transformOrigin: "0 0",
          transform: `scale(${scale}) translate(${-frame.squareX}px, ${-frame.squareY}px)`,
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
