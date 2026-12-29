import type { Key } from "@lichess-org/chessground/types";
import { type Color, makeSquare, type NormalMove, parseSquare, parseUci } from "chessops";
import { chessgroundDests, chessgroundMove } from "chessops/compat";
import { useAtomValue } from "jotai";
import { useRef } from "react";
import { Chessground } from "@/chessground/Chessground";
import { BoardBadge } from "@/components/boards/BoardBadge";
import { moveHighlightAtom, showCoordinatesAtom, showDestsAtom } from "@/state/atoms";
import boardClasses from "@/styles/Chessboard.module.css";
import { positionFromFen } from "@/utils/chessops";
import type { Classification } from "@/utils/classification/types";
import layout from "@/components/boards/BoardFrame.module.css";

export function WarmupBoard({
  fen,
  orientation,
  last,
  tone = null,
  badge = null,
  answer = null,
  expected = null,
  checking = false,
  active,
  onMove,
}: {
  fen: string;
  orientation: Color;
  /** The last move, in UCI. */
  last: string | null;
  /** Colours the last move's squares, and marks its square with `badge`. */
  tone?: Classification | null;
  badge?: Classification | null;
  /** A move shown with an arrow. */
  answer?: string | null;
  /** The move asked for: tells which piece a pawn becomes, a queen otherwise. */
  expected?: string | null;
  checking?: boolean;
  /** Whether the player moves now. */
  active: boolean;
  onMove: (move: NormalMove) => void;
}) {
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const showDests = useAtomValue(showDestsAtom);
  const moveHighlight = useAtomValue(moveHighlightAtom);
  const boardRef = useRef<HTMLDivElement>(null);
  const [pos] = positionFromFen(fen);
  if (!pos) return null;
  const move = last ? parseUci(last) : undefined;
  const squares = move && chessgroundMove(move);
  const arrow = answer ? parseUci(answer) : undefined;

  const play = (orig: Key, dest: Key) => {
    const from = parseSquare(orig)!;
    const to = parseSquare(dest)!;
    const rank = Math.floor(to / 8);
    const promotes = pos.board.get(from)?.role === "pawn" && (rank === 0 || rank === 7);
    const wanted = expected ? parseUci(expected) : undefined;
    const same = wanted && "from" in wanted && wanted.from === from && wanted.to === to;
    onMove({ from, to, promotion: promotes ? (same && wanted.promotion) || "queen" : undefined });
  };

  return (
    <div className={layout.frame}>
      <div ref={boardRef} className={boardClasses.chessboard}>
        <Chessground
          fen={fen}
          orientation={orientation}
          turnColor={pos.turn}
          coordinates={showCoordinates !== "no"}
          check={pos.isCheck() && pos.turn}
          lastMove={moveHighlight || tone ? squares : undefined}
          highlight={{
            lastMove: true,
            check: true,
            custom: new Map(tone ? squares?.map((key) => [key, `cb-cls-${tone}`]) : []),
          }}
          drawable={{
            enabled: true,
            visible: true,
            autoShapes:
              arrow && "from" in arrow
                ? [
                    {
                      orig: makeSquare(arrow.from) as Key,
                      dest: makeSquare(arrow.to) as Key,
                      brush: "green",
                    },
                  ]
                : [],
          }}
          movable={{
            free: false,
            color: active ? pos.turn : undefined,
            dests: chessgroundDests(pos),
            showDests,
            events: { after: play },
          }}
        />
        <BoardBadge
          classification={badge}
          analysing={checking}
          square={move?.to}
          orientation={orientation}
          containerRef={boardRef}
        />
      </div>
    </div>
  );
}
