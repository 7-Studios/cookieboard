import type { Color, Square } from "chessops";
import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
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

  useEffect(() => {
    onPlayingChange(playing);
  }, [playing, onPlayingChange]);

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

  if (!playing || square === undefined || !board) return null;
  const { file, rank } = squareToCoordinates(square, orientation);
  const cell = board.size / 8;
  const scale = cell / ANIMATION_FRAME.square; // board px per video px
  return (
    <video
      key={nodeKey}
      src={url}
      autoPlay
      muted
      playsInline
      onEnded={() => setFinished(nodeKey)}
      onError={() => setFinished(nodeKey)}
      style={{
        position: "absolute",
        left: board.x + (file - 1) * cell - ANIMATION_FRAME.squareX * scale,
        top: board.y + (8 - rank) * cell - ANIMATION_FRAME.squareY * scale,
        width: ANIMATION_FRAME.width * scale,
        height: ANIMATION_FRAME.height * scale,
        objectFit: "fill",
        maxWidth: "none",
        pointerEvents: "none",
        zIndex: 12,
      }}
    />
  );
}
