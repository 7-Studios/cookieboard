import { Box, Portal } from "@mantine/core";
import type { Key } from "@lichess-org/chessground/types";
import { makeSquare } from "chessops";
import { useAtomValue } from "jotai";
import { useContext, useEffect, useRef, useState } from "react";
import { Chessground } from "@/chessground/Chessground";
import { moveHighlightAtom, previewBoardOnHoverAtom } from "@/state/atoms";
import { getNodeAtPath } from "@/utils/treeReducer";
import classes from "./MovePreview.module.css";
import { TreeStateContext } from "./TreeStateContext";

const SIZE = 220;
const DELAY = 100;

/**
 * Hover preview of a move in the move list: a small board with the position after
 * the move (last move highlighted), shown after a short delay, without changing the
 * main board. Follows the "preview board on hover" setting.
 */
export function useMovePreview(movePath: number[], enabled: boolean) {
  const store = useContext(TreeStateContext)!;
  const setting = useAtomValue(previewBoardOnHoverAtom);
  const moveHighlight = useAtomValue(moveHighlightAtom);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const timer = useRef<number | null>(null);
  const active = enabled && setting;

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  const handlers = active
    ? {
        onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
          const target = e.currentTarget;
          clear();
          timer.current = window.setTimeout(() => setAnchor(target.getBoundingClientRect()), DELAY);
        },
        onMouseLeave: () => {
          clear();
          setAnchor(null);
        },
        onMouseDown: () => {
          clear();
          setAnchor(null);
        },
      }
    : {};

  let popover: React.ReactNode = null;
  if (active && anchor) {
    const state = store.getState();
    const node = getNodeAtPath(state.root, movePath);
    if (node?.fen) {
      const move = node.move;
      const lastMove: Key[] | undefined =
        moveHighlight && move && "from" in move
          ? [makeSquare(move.from) as Key, makeSquare(move.to) as Key]
          : undefined;
      // Left of the move, vertically centred on it, kept inside the window.
      const left = Math.max(8, anchor.left - SIZE - 12);
      const top = Math.min(
        window.innerHeight - SIZE - 8,
        Math.max(8, anchor.top + anchor.height / 2 - SIZE / 2),
      );
      popover = (
        <Portal>
          <Box
            data-move-preview
            className={classes.preview}
            pos="fixed"
            w={SIZE}
            h={SIZE}
            style={{
              top,
              left,
              zIndex: 400,
              pointerEvents: "none",
              borderRadius: 6,
              overflow: "hidden",
              boxShadow: "var(--cb-shadow-card, 0 12px 20px rgba(5, 3, 2, 0.34))",
            }}
          >
            <Chessground
              fen={node.fen}
              coordinates={false}
              viewOnly
              orientation={state.headers.orientation ?? "white"}
              lastMove={lastMove}
              check={false}
            />
          </Box>
        </Portal>
      );
    }
  }
  return { handlers, popover };
}
