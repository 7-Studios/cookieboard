import type { Color, Square } from "chessops";
import { useEffect, useState } from "react";
import type { Classification } from "@/utils/classification/types";
import { squareToCoordinates } from "@/utils/chessops";
import {
  ANIMATION_FRAME,
  classificationAnimationUrl,
} from "@/utils/packs/classificationAnimations";
import { playSoundEvent } from "@/utils/sound";

/**
 * chess.com's badge animation over the destination square when the current move
 * has one (Brilliant, Great). Positioned in % of the board, so it scales with it.
 * `onPlayingChange` lets the board hide the static badge while it plays (the last
 * frame is the resting badge).
 */
export function BadgeAnimation({
  classification,
  square,
  orientation,
  nodeKey,
  onPlayingChange,
}: {
  classification: Classification | null;
  square: Square | undefined;
  orientation: Color;
  nodeKey: string;
  onPlayingChange: (playing: boolean) => void;
}) {
  const url = classification ? classificationAnimationUrl(classification) : undefined;
  const [finished, setFinished] = useState<string | null>(null);
  const playing = !!url && square !== undefined && finished !== nodeKey;

  useEffect(() => {
    onPlayingChange(playing);
  }, [playing, onPlayingChange]);

  // The Brilliant cue plays with its animation (navigation skips the move sound).
  useEffect(() => {
    if (classification === "brilliant") playSoundEvent("brilliant", { exact: true, force: true });
  }, [nodeKey, classification]);

  if (!playing || square === undefined) return null;
  const { file, rank } = squareToCoordinates(square, orientation);
  const scale = 12.5 / ANIMATION_FRAME.square; // % of the board per video pixel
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
        left: `${(file - 1) * 12.5 - ANIMATION_FRAME.squareX * scale}%`,
        top: `${(8 - rank) * 12.5 - ANIMATION_FRAME.squareY * scale}%`,
        width: `${ANIMATION_FRAME.width * scale}%`,
        height: `${ANIMATION_FRAME.height * scale}%`,
        pointerEvents: "none",
        zIndex: 12,
      }}
    />
  );
}
