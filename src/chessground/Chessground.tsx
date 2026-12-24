import { Chessground as NativeChessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { Config } from "@lichess-org/chessground/config";
import { Box } from "@mantine/core";
import { useAtomValue } from "jotai";
import {
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useReducer,
  useRef,
} from "react";
import { boardImageAtom, is3dAtom, moveMethodAtom, pieceAnimationAtom } from "@/state/atoms";
import { playSoundEvent } from "@/utils/sound";
import type { NormalMove } from "chessops";
import { finishDrawingAtPointer } from "./finishDrawing";
import { useDrawings } from "./useDrawings";
import { usePremoves } from "./usePremoves";
import { syncBoardBounds } from "./syncBoardBounds";

const BOARD_COORDINATE_COLORS: Record<string, { white: string; black: string }> = {
  blue: { white: "#dee3e6", black: "#788a94" },
  blue2: { white: "#97b2c7", black: "#546f82" },
  blue3: { white: "#d9e0e6", black: "#315991" },
  blue4: { white: "#e9e9d1", black: "#4e7293" },
  "blue-marble": { white: "#eae6dd", black: "#7c7f87" },
  canvas2: { white: "#d7daeb", black: "#547388" },
  wood: { white: "#d8a45b", black: "#9b4d0f" },
  wood2: { white: "#a38b5d", black: "#6c5017" },
  wood3: { white: "#d0ceca", black: "#755839" },
  wood4: { white: "#caaf7d", black: "#7b5330" },
  maple: { white: "#e8ceab", black: "#bc7944" },
  maple2: { white: "#e2c89f", black: "#963" },
  leather: { white: "#d1d1c9", black: "#c28e16" },
  green: { white: "#ffd", black: "#6d8753" },
  brown: { white: "#edd6b0", black: "#b88762" },
  "pink-pyramid": { white: "#e8e9b7", black: "#ed7272" },
  marble: { white: "#93ab91", black: "#4f644e" },
  "green-plastic": { white: "#f2f9bb", black: "#59935d" },
  grey: { white: "#b8b8b8", black: "#7d7d7d" },
  metal: { white: "#c9c9c9", black: "#727272" },
  olive: { white: "#b8b19f", black: "#6d6655" },
  newspaper: { white: "#fff", black: "#8d8d8d" },
  purple: { white: "#9f90b0", black: "#7d4a8d" },
  "purple-diag": { white: "#e5daf0", black: "#957ab0" },
  ic: { white: "#ececec", black: "#c1c18e" },
  horsey: { white: "#f0d9b5", black: "#946f51" },
  gray: { white: "#e9ecef", black: "#868e96" },
};

function getBoardCoordinateColors(boardImage: string): {
  white: string;
  black: string;
} {
  const boardKey = boardImage.replace(/\.[^/.]+$/, "");
  return (
    BOARD_COORDINATE_COLORS[boardKey] ?? {
      white: "rgba(255, 255, 255, 0.8)",
      black: "rgba(72, 72, 72, 0.8)",
    }
  );
}

const PIECE_ANIMATION_MS = { none: 0, fast: 120, normal: 200, slow: 400 };

export function pieceAnimation(
  speed: keyof typeof PIECE_ANIMATION_MS,
  animation: Config["animation"],
): Config["animation"] {
  const duration = PIECE_ANIMATION_MS[speed];
  return { ...animation, enabled: (animation?.enabled ?? true) && duration > 0, duration };
}

/** "grab" over a movable piece, "grabbing" while dragging, "" otherwise (right-click drawing too). */
export function boardCursor(
  api: Api,
  e: Pick<PointerEvent, "clientX" | "clientY" | "buttons">,
): string {
  const s = api.state;
  if (e.buttons & 2 || s.drawable.current) return "";
  if (s.draggable.current) return "grabbing";
  if (s.viewOnly || !s.movable.color) return "";
  const key = api.getKeyAtDomPos([e.clientX, e.clientY]);
  const piece = key ? s.pieces.get(key) : undefined;
  if (!piece) return "";
  const movable = s.movable.free || s.movable.color === "both" || s.movable.color === piece.color;
  const premovable = s.premovable.enabled && piece.color === s.movable.color;
  return movable || premovable ? "grab" : "";
}

/**
 * What a drop will do: "move" (legal), "premove" (left to chessground), "back" (no
 * move: the piece returns to its square) or null when no drag is in progress.
 * The other side's pieces can be dragged (movable color "both") but have no dests,
 * so they always go back.
 */
export function dropOutcome(
  api: Api,
  e: Pick<PointerEvent, "clientX" | "clientY">,
): { kind: "move" | "premove" | "back"; onBoard: boolean } | null {
  const s = api.state;
  const cur = s.draggable.current;
  if (!cur?.started || s.viewOnly || s.movable.free || cur.newPiece) return null;
  const piece = s.pieces.get(cur.orig);
  if (!piece) return null;
  const dest = api.getKeyAtDomPos([e.clientX, e.clientY]);
  const onBoard = !!dest && dest !== cur.orig;
  const premove =
    s.premovable.enabled && s.movable.color === piece.color && piece.color !== s.turnColor;
  if (premove) return { kind: "premove", onBoard };
  if (dest && s.movable.dests?.get(cur.orig)?.includes(dest)) return { kind: "move", onBoard };
  return { kind: "back", onBoard };
}

/** True when a dragged piece is dropped on another square it cannot legally reach. */
export function isIllegalDrop(api: Api, e: Pick<PointerEvent, "clientX" | "clientY">): boolean {
  const outcome = dropOutcome(api, e);
  return outcome?.kind === "back" && outcome.onBoard;
}

/**
 * Column and row (from the top left) of the square under the pointer. Off the board it is
 * the nearest square, like chess.com.
 */
export function squareUnder(
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
  e: Pick<MouseEvent, "clientX" | "clientY">,
): [number, number] {
  const index = (offset: number, size: number) =>
    Math.min(7, Math.max(0, Math.floor((offset / size) * 8)));
  return [
    index(e.clientX - bounds.left, bounds.width),
    index(e.clientY - bounds.top, bounds.height),
  ];
}

/** Outlines the square under the dragged piece; without a pointer, hides the outline. */
function outlineSquare(wrap: HTMLElement, api: Api, e?: Pick<MouseEvent, "clientX" | "clientY">) {
  let outline = wrap.querySelector<HTMLElement>("cb-drag-square");
  if (!e) {
    if (outline) outline.style.display = "none";
    return;
  }
  if (!outline) {
    // Chessground only manages its own piece and square elements, and drops this one
    // when it rebuilds the board (flip), so it is looked up every time.
    outline = document.createElement("cb-drag-square");
    wrap.querySelector("cg-board")?.append(outline);
  }
  const [column, row] = squareUnder(api.state.dom.bounds(), e);
  outline.style.transform = `translate(${column * 100}%, ${row * 100}%)`;
  outline.style.display = "";
}
export interface ChessgroundRef {
  cancelPremove: () => void;
}

interface ChessgroundProps extends Config {
  setBoardFen?: (fen: string) => void;
  ref?: Ref<ChessgroundRef>;
  onPremove?: (move: NormalMove, premove: boolean) => void;
}

export function Chessground({ ref, onPremove, ...props }: ChessgroundProps) {
  const apiRef = useRef<Api | null>(null);

  const boardRef = useRef<HTMLDivElement>(null);

  const moveMethod = useAtomValue(moveMethodAtom);
  const is3d = useAtomValue(is3dAtom);
  const animationSpeed = useAtomValue(pieceAnimationAtom);

  const { cancel, modal, premovable, preview, hasQueue } = usePremoves(apiRef, props, onPremove);

  // A layout effect, so that when React re-runs every effect (hot reload) the new board
  // exists before the passive effects below attach the cursor and bounds listeners to it.
  useLayoutEffect(
    () => () => {
      apiRef.current?.destroy();
      apiRef.current = null;
    },
    [],
  );

  const { drawable, clearDrawings } = useDrawings(props);

  // Chessground moves the piece on the drop but reports the move from a timer. A render in
  // between (a clock tick, engine lines, the click that clears arrows) still has the old
  // position: it put the piece back, and the move then slid it to its square again. Such a
  // render waits until the move has been reported.
  const reporting = useRef(false);
  const waiting = useRef(false);
  const settledFen = useRef<string | undefined>(undefined);
  const [, renderAgain] = useReducer((n: number) => n + 1, 0);

  useLayoutEffect(() => {
    const element = boardRef.current;
    if (!element) return;
    if (reporting.current) {
      waiting.current = true;
      return;
    }
    // Snap queued pieces into place, but keep the opponent's reply animated.
    const instantPreview = preview && props.turnColor !== props.movable?.color;
    const config: Config = {
      ...props,
      // Chessground adds each drawn shape to the list it is given. The React Compiler reuses
      // a literal `shapes: []` between renders, so without a copy old shapes stayed in it and
      // drawing one again erased or repeated another.
      ...(drawable && { drawable: { ...drawable, shapes: [...(drawable.shapes ?? [])] } }),
      premovable,
      movable: {
        ...props.movable,
        events: {
          ...props.movable?.events,
          after: (orig, dest, metadata) => {
            reporting.current = false;
            settledFen.current = apiRef.current?.getFen();
            props.movable?.events?.after?.(orig, dest, metadata);
            if (waiting.current) {
              waiting.current = false;
              renderAgain();
            }
          },
        },
      },
      fen: preview?.fen ?? props.fen,
      highlight: { ...props.highlight, custom: preview?.custom ?? props.highlight?.custom },
      events: {
        ...props.events,
        change: () => {
          const api = apiRef.current;
          if (props.setBoardFen && api) {
            props.setBoardFen(api.getFen());
          }
        },
      },
      draggable: {
        // Like chess.com, the piece jumps to the pointer as soon as it is pressed.
        distance: 0,
        ...props.draggable,
        enabled: moveMethod !== "select",
      },
      selectable: {
        ...props.selectable,
        enabled: moveMethod !== "drag",
      },
      addPieceZIndex: is3d,
      animation: pieceAnimation(instantPreview ? "none" : animationSpeed, props.animation),
    };
    const api = apiRef.current;
    if (api) {
      const nextHighlights = config.highlight?.custom;
      const previousHighlights = api.state.highlight.custom;
      const highlightsChanged =
        previousHighlights?.size !== nextHighlights?.size ||
        (nextHighlights &&
          [...nextHighlights].some(([key, value]) => previousHighlights?.get(key) !== value));
      api.set(config);
      // Chessground normally queues its render for the next frame. Paint the new
      // square classes now so the React badge and the move color appear together.
      if (instantPreview || highlightsChanged) api.state.dom.redrawNow(true);
    } else {
      // Share Chessground's device-pixel-rounded dimensions with sibling overlays.
      const frame = element.parentElement;
      apiRef.current = NativeChessground(element, {
        ...config,
        addDimensionsCssVarsTo: frame?.hasAttribute("data-board-frame") ? frame : element,
      });
    }
    settledFen.current = apiRef.current?.getFen();
  });

  useImperativeHandle(ref, () => ({ cancelPremove: cancel }));

  useEffect(() => {
    const api = apiRef.current;
    if (!api || !boardRef.current) return;
    const stopSync = syncBoardBounds(boardRef.current, api);
    const stopFinish = finishDrawingAtPointer(boardRef.current, api);
    return () => {
      stopSync();
      stopFinish();
    };
  }, []);

  // Chessground's own handlers have run when these reach the window, so pieces that no longer
  // match the last position given to it mean a move was just made and is still to be reported.
  // (Free boards report changes another way.)
  useEffect(() => {
    const check = () => {
      const api = apiRef.current;
      if (api && !api.state.movable.free && api.getFen() !== settledFen.current)
        reporting.current = true;
    };
    const events = ["mousedown", "mouseup", "touchstart", "touchend"];
    for (const event of events) window.addEventListener(event, check);
    return () => {
      for (const event of events) window.removeEventListener(event, check);
    };
  }, []);

  // chess.com-style drag: open hand over pieces that can move; from the press on, a
  // closed hand and an outline on the square under the pointer.
  useEffect(() => {
    const api = apiRef.current;
    const el = boardRef.current;
    if (!api || !el) return;
    const update = (e: MouseEvent) => {
      const dragging = !!api.state.draggable.current;
      const inside = e.target instanceof Node && el.contains(e.target);
      el.dataset.cbCursor = inside || dragging ? boardCursor(api, e) : "";
      outlineSquare(el, api, dragging ? e : undefined);
    };
    const touchEnd = () => {
      el.dataset.cbCursor = "";
      outlineSquare(el, api);
    };
    const drop = (e: PointerEvent) => {
      // Runs before chessground's mouseup handler, while the drag is still in its state.
      const outcome = dropOutcome(api, e);
      if (outcome?.kind === "back" && outcome.onBoard)
        playSoundEvent("illegal", { exact: true, force: true });
    };
    // On the window, these run after chessground's own handlers on the board and the
    // document, so the drag state is current. The piece can be dragged off the board.
    window.addEventListener("pointermove", update);
    window.addEventListener("mousedown", update);
    window.addEventListener("mouseup", update);
    window.addEventListener("touchend", touchEnd);
    window.addEventListener("touchcancel", touchEnd);
    el.addEventListener("pointerup", drop);
    return () => {
      window.removeEventListener("pointermove", update);
      window.removeEventListener("mousedown", update);
      window.removeEventListener("mouseup", update);
      window.removeEventListener("touchend", touchEnd);
      window.removeEventListener("touchcancel", touchEnd);
      el.removeEventListener("pointerup", drop);
      outlineSquare(el, api);
    };
  }, []);

  const boardImage = useAtomValue(boardImageAtom);
  const boardCoordColors = getBoardCoordinateColors(boardImage);
  const boardImagePath = is3d ? `/board-3d/${boardImage}` : `/board/${boardImage}`;

  // 3D mode uses padding-bottom to create 476:512 ratio
  // 2D mode uses aspect-ratio: 1 to maintain square
  const boardStyle = is3d
    ? { width: "100%", paddingBottom: "91%", position: "relative" as const }
    : { width: "100%", aspectRatio: 1 };

  return (
    <>
      {modal}
      <Box
        onPointerDownCapture={(event) => {
          if (event.button === 2 && (hasQueue || apiRef.current?.state.premovable.current))
            cancel();
        }}
        onClick={clearDrawings}
        className={is3d ? "is3d" : undefined}
        style={{
          ...boardStyle,
          "--board-image": `url('${boardImagePath}')`,
          "--board-coord-color-white": boardCoordColors.white,
          "--board-coord-color-black": boardCoordColors.black,
        }}
        ref={boardRef}
      />
    </>
  );
}
