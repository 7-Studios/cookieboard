import type { DrawBrushes, DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { ActionIcon, Box, Center, Group, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconChevronRight } from "@tabler/icons-react";
import {
  makeSquare,
  makeUci,
  type NormalMove,
  type Piece,
  parseSquare,
  parseUci,
  type SquareName,
} from "chessops";
import { chessgroundDests, chessgroundMove } from "chessops/compat";
import { makeFen, parseFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import { useAtom, useAtomValue } from "jotai";
import { memo, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useTranslation } from "react-i18next";
import { match } from "ts-pattern";
import { useStore } from "zustand";
import type { Score } from "@/bindings";
import { useShallow } from "zustand/react/shallow";
import { Chessground, type ChessgroundRef } from "@/chessground/Chessground";
import {
  autoPromoteAtom,
  bestMovesFamily,
  currentEvalOpenAtom,
  currentShowCommentsAtom,
  currentTabAtom,
  deckAtomFamily,
  enableBoardScrollAtom,
  forcedEnPassantAtom,
  is3dAtom,
  materialDisplayAtom,
  moveHighlightAtom,
  moveInputAtom,
  practiceCardStartTimeAtom,
  practiceSessionStatsAtom,
  practiceStateAtom,
  showArrowsAtom,
  showConsecutiveArrowsAtom,
  showCoordinatesAtom,
  showDestsAtom,
  showVariationArrowsAtom,
  snapArrowsAtom,
} from "@/state/atoms";
import { hideBestMoveAtom, linePreviewAtom, tacticPreviewAtom } from "@/state/tacticPreview";
import { keyMapAtom } from "@/state/keybinds";
import { REVIEW_BEST_ARROW_COLOR } from "@/styles/boardColors";
import classes from "@/styles/Chessboard.module.css";
import { getMoveDestination, getVariationLine } from "@/utils/chess";
import { chessopsError, forceEnPassant, positionFromFen } from "@/utils/chessops";
import { gameOutcomeBadges, type OutcomeBadge } from "@/utils/gameOutcome";
import { getTabFile, getTabGameNumber } from "@/utils/tabs";
import {
  ARROW_COLORS,
  DRAWING_BRUSHES,
  ENGINE_ARROW_COLORS,
  ENGINE_ARROW_OPACITY,
  squareHighlightOf,
  squareHighlightSvg,
  styledArrow,
  stylizeShapes,
  tacticShapes,
} from "@/chessground/arrows";
import {
  analysingBoardSvg,
  badgeOnTop,
  classificationBoardSvg,
} from "@/components/icons/classification/glyphs";
import {
  findBestReply,
  findClassifiedMove,
  findMoveClassification,
} from "@/utils/classification/lookup";
import { reportScore } from "@/utils/reports/positionScore";
import { classificationKey } from "@/utils/classification/classify";
import { type Classification, nagClassification } from "@/utils/classification/types";
import ShowMaterial from "../common/ShowMaterial";
import { TreeStateContext } from "../common/TreeStateContext";
import FideInfo from "../databases/FideInfo";
import { updateCardPerformance } from "../files/opening";
import { arrowColors } from "../panels/analysis/BestMoves";
import AnnotationHint from "./AnnotationHint";
import { BadgeAnimation } from "./BadgeAnimation";
import { BoardBadge } from "./BoardBadge";
import { GameOutcomeBadges, outcomeBadgeShape } from "./GameOutcomeBadges";
import { BoardBar } from "./BoardBar";
import { ShapeOverlay } from "./ShapeOverlay";
import Clock from "./Clock";
import EvalBar from "./EvalBar";
import MoveInput from "./MoveInput";
import PromotionModal from "./PromotionModal";

/** Classifications that found the best move (no "missed best move" arrow). */
// The review's "best move" arrow only shows when the played move lost something
// real (Excellent and Good are close enough to the best move not to need it).
const MISSED_BEST_EXEMPT = new Set<Classification>([
  "best",
  "book",
  "brilliant",
  "great",
  "excellent",
  "good",
]);
// Engine arrows: an alternative line gets an arrow only when it is about as good as
// the best one (win chance within this many points). A clearly best move stands alone.
const ALTERNATIVE_MAX_GAP = 2.5;
const LARGE_BRUSH = 11;
const MEDIUM_BRUSH = 7.5;
const SMALL_BRUSH = 4;
const BAR_HEIGHT = "1.9rem";
/** The row of controls under the board, with its gap. */
const CONTROLS_HEIGHT = "2.75rem";

interface ChessboardProps {
  analysisBoard?: boolean;
  editingMode: boolean;
  viewOnly?: boolean;
  disableVariations?: boolean;
  movable?: "both" | "white" | "black" | "turn" | "none";
  boardRef: React.MutableRefObject<HTMLDivElement | null>;
  whiteTime?: number;
  blackTime?: number;
  practicing?: boolean;
  selectedPiece?: Piece | null;
  onMove?: (uci: string, premove: boolean) => void;
  cgRef?: React.Ref<ChessgroundRef>;
  enablePremoves?: boolean;
  /** Row of buttons under the board. */
  controls?: ReactNode;
  /**
   * The evaluation of a game being trained, in place of the one saved in the moves. While it
   * is not `shown` its column stays empty, so the board keeps its size.
   */
  evaluation?: { shown: boolean; score: Score | null };
  /** Marks of the screen around the board: hints, the move pointed at in a list. */
  marks?: DrawShape[];
  /** The board is only being explored: no move decides a result. */
  exploring?: boolean;
}

function Board({
  analysisBoard,
  editingMode,
  viewOnly,
  disableVariations,
  movable = "turn",
  boardRef,
  whiteTime,
  blackTime,
  practicing,
  selectedPiece,
  onMove,
  cgRef,
  enablePremoves = false,
  controls,
  evaluation,
  marks,
  exploring,
}: ChessboardProps) {
  const { t } = useTranslation();

  const is3d = useAtomValue(is3dAtom);

  const store = useContext(TreeStateContext)!;

  const root = useStore(store, (s) => s.root);
  const rootFen = useStore(store, (s) => s.root.fen);
  const moves = useStore(
    store,
    useShallow((s) => getVariationLine(s.root, s.position)),
  );
  const headers = useStore(store, (s) => s.headers);
  const currentNode = useStore(store, (s) => s.currentNode());
  const inVariation = useStore(store, (s) => s.position.some((index) => index !== 0));
  const reportState = useStore(store, (s) => s.report);
  const currentClassified = findMoveClassification(
    reportState,
    currentNode.halfMoves,
    currentNode.fen,
  );
  const currentClassification = currentClassified?.classification;

  const arrows = useAtomValue(
    bestMovesFamily({
      fen: rootFen,
      gameMoves: moves,
    }),
  );

  const goToNext = useStore(store, (s) => s.goToNext);
  const goToPrevious = useStore(store, (s) => s.goToPrevious);
  const storeMakeMove = useStore(store, (s) => s.makeMove);
  const setHeaders = useStore(store, (s) => s.setHeaders);
  const clearShapes = useStore(store, (s) => s.clearShapes);
  const setShapes = useStore(store, (s) => s.setShapes);
  const setFen = useStore(store, (s) => s.setFen);

  const [pos, error] = positionFromFen(currentNode.fen);
  const [whiteFideOpen, setWhiteFideOpen] = useState(false);
  const [blackFideOpen, setBlackFideOpen] = useState(false);

  const moveInput = useAtomValue(moveInputAtom);
  const showDests = useAtomValue(showDestsAtom);
  const moveHighlight = useAtomValue(moveHighlightAtom);
  const showArrows = useAtomValue(showArrowsAtom);
  const showVariationArrows = useAtomValue(showVariationArrowsAtom);
  const showConsecutiveArrows = useAtomValue(showConsecutiveArrowsAtom);
  const autoPromote = useAtomValue(autoPromoteAtom);
  const forcedEP = useAtomValue(forcedEnPassantAtom);
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const materialDisplay = useAtomValue(materialDisplayAtom);

  let dests: Map<SquareName, SquareName[]> = pos ? chessgroundDests(pos) : new Map();
  if (forcedEP && pos) {
    dests = forceEnPassant(dests, pos);
  }

  const [pendingMove, setPendingMove] = useState<NormalMove | null>(null);

  const turn = pos?.turn || "white";
  const orientation = headers.orientation || "white";
  const toggleOrientation = () =>
    setHeaders({
      ...headers,
      fen: root.fen,
      orientation: orientation === "black" ? "white" : "black",
    });

  const keyMap = useAtomValue(keyMapAtom);
  useHotkeys(keyMap.SWAP_ORIENTATION.keys, () => toggleOrientation());
  const currentTab = useAtomValue(currentTabAtom);
  const tabFile = getTabFile(currentTab);
  const [evalOpen, setEvalOpen] = useAtom(currentEvalOpenAtom);

  const [deck, setDeck] = useAtom(
    deckAtomFamily({
      file: tabFile?.path || "",
      game: getTabGameNumber(currentTab),
    }),
  );

  const [practiceState, setPracticeState] = useAtom(practiceStateAtom);
  const [sessionStats, setSessionStats] = useAtom(practiceSessionStatsAtom);
  const cardStartTime = useAtomValue(practiceCardStartTimeAtom);

  async function makeMove(move: NormalMove, premove = false) {
    if (!pos) return;
    const san = makeSan(pos, move);
    if (practicing) {
      const c = deck.positions.find((c) => c.fen === currentNode.fen);
      if (!c) {
        return;
      }

      const i = deck.positions.indexOf(c);
      const timeTaken = Date.now() - cardStartTime;

      if (san !== c.answer) {
        if (sessionStats.mode !== "full") {
          updateCardPerformance(setDeck, i, c.card, 1);
        }
        setPracticeState({
          phase: "incorrect",
          currentFen: c.fen,
          answer: c.answer,
          playedMove: san,
          positionIndex: i,
          timeTaken,
        });
        setSessionStats((prev) => ({
          ...prev,
          incorrect: prev.incorrect + 1,
          streak: 0,
        }));
        notifications.show({
          title: t("Common.Incorrect"),
          message: t("Board.Practice.CorrectMoveWas", { move: c.answer }),
          color: "red",
        });
        await new Promise((resolve) => setTimeout(resolve, 500));
        goToNext();
      } else {
        storeMakeMove({
          payload: move,
        });
        setPendingMove(null);
        setPracticeState({
          phase: "correct",
          currentFen: c.fen,
          answer: c.answer,
          positionIndex: i,
          timeTaken,
        });
      }
    } else {
      storeMakeMove({
        payload: move,
        exploratory: analysisBoard && !practicing,
        clock: pos.turn === "white" ? whiteTime : blackTime,
        changeHeaders: !exploring,
      });
      setPendingMove(null);

      if (onMove) {
        onMove(makeUci(move), premove);
      }
    }
  }

  // Game Review: after a report move that was not the best one, a blue arrow shows
  // the move the engine preferred in the position before (only report moves). It
  // replaces the live engine arrows on that position, so it is the only blue arrow.
  const reportMove = findClassifiedMove(reportState.active, currentNode.halfMoves, currentNode.fen);
  const [preview, setPreview] = useAtom(tacticPreviewAtom);
  const tactic =
    analysisBoard &&
    !editingMode &&
    !practicing &&
    !inVariation &&
    preview &&
    preview.move === reportMove
      ? preview.tactic
      : null;
  // Hovering a move of a report line card shows that position on this board.
  const linePreview = useAtomValue(linePreviewAtom);
  const hover =
    analysisBoard &&
    !editingMode &&
    !practicing &&
    !inVariation &&
    !tactic &&
    linePreview &&
    linePreview.move === reportMove
      ? linePreview
      : null;
  const previewing = !!tactic || !!hover;
  const boardFen = hover?.fen ?? tactic?.fen ?? currentNode.fen;
  const boardScore = hover
    ? hover.score
    : tactic && reportMove
      ? reportState.active?.analysis[reportMove.ply - 1]?.best[0]?.score
      : (evaluation?.score ??
        currentNode.score ??
        reportScore(reportState.active, reportMove, currentNode));
  // After a blunder, show the opponent's reply alongside the missed best move.
  const blunderReply =
    !(practicing && practiceState.phase === "waiting") &&
    currentClassification === "blunder" &&
    currentClassified
      ? findBestReply(reportState, currentClassified)
      : null;
  const hideBestMove = useAtomValue(hideBestMoveAtom) && analysisBoard;
  const missedBest =
    !hideBestMove &&
    reportMove?.bestUci &&
    reportMove.classification &&
    !MISSED_BEST_EXEMPT.has(reportMove.classification) &&
    reportMove.bestUci !== reportMove.uci
      ? parseUci(reportMove.bestUci)
      : undefined;

  let shapes: DrawShape[] = [];
  if (missedBest && "from" in missedBest) {
    shapes.push(
      styledArrow(
        makeSquare(missedBest.from)!,
        makeSquare(missedBest.to)!,
        orientation,
        REVIEW_BEST_ARROW_COLOR,
      ),
    );
  }
  if (
    !hideBestMove &&
    !missedBest &&
    !blunderReply &&
    showArrows &&
    evalOpen &&
    arrows.size > 0 &&
    pos
  ) {
    const entries = Array.from(arrows.entries()).sort((a, b) => a[0] - b[0]);
    for (const [i, moves] of entries) {
      if (i < 4) {
        const bestWinChance = moves[0].winChance;
        for (const [j, { pv, winChance }] of moves.entries()) {
          if (j > 0 && bestWinChance - winChance >= ALTERNATIVE_MAX_GAP) continue;
          let prevSquare = null;
          for (const [ii, uci] of pv.entries()) {
            const m = parseUci(uci)! as NormalMove;

            const from = makeSquare(m.from)!;
            const to = makeSquare(m.to)!;
            if (prevSquare === null) {
              prevSquare = from;
            }
            const brushSize = match(bestWinChance - winChance)
              .when(
                (d) => d < 2.5,
                () => LARGE_BRUSH,
              )
              .when(
                (d) => d < 5,
                () => MEDIUM_BRUSH,
              )
              .otherwise(() => SMALL_BRUSH);

            if (ii === 0 || (showConsecutiveArrows && j === 0 && ii % 2 === 0)) {
              if (
                ii < 5 && // max 3 arrows
                !shapes.find((s) => s.orig === from && s.dest === to) &&
                prevSquare === from
              ) {
                shapes.push({
                  orig: from,
                  dest: to,
                  brush: j === 0 ? arrowColors[i].strong : arrowColors[i].pale,
                  modifiers: {
                    lineWidth: brushSize,
                  },
                });
                prevSquare = to;
              } else {
                break;
              }
            }
          }
        }
      }
    }
  }

  // CookieBoard: engine arrows in chess.com style (light blue for the first engine).
  shapes = shapes.map((s) => {
    const slot = arrowColors.findIndex((c) => c.strong === s.brush || c.pale === s.brush);
    if (slot === -1 || !s.dest) return s;
    const weight = s.brush === arrowColors[slot].strong ? "primary" : "secondary";
    return styledArrow(
      s.orig,
      s.dest,
      orientation,
      ENGINE_ARROW_COLORS[slot],
      weight,
      weight === "primary" ? ENGINE_ARROW_OPACITY : undefined,
    );
  });

  // Variation arrows: show all children moves when there are alternatives
  if (showVariationArrows && !practicing && !exploring && currentNode.children.length > 1) {
    for (const child of currentNode.children) {
      if (child.move) {
        const m = child.move as NormalMove;
        const from = makeSquare(m.from);
        const to = makeSquare(m.to);
        if (from && to && !shapes.find((s) => s.orig === from && s.dest === to)) {
          shapes.push({
            orig: from,
            dest: to,
            brush: "variation",
            modifiers: {
              lineWidth: MEDIUM_BRUSH,
            },
          });
        }
      }
    }
  }

  const awaitingMove = practicing && practiceState.phase === "waiting";
  const recordedEnding = !inVariation && !currentNode.children[0] && !!currentNode.move;
  const outcomes =
    pos && !editingMode && !practicing && !previewing
      ? gameOutcomeBadges(
          pos,
          recordedEnding
            ? { result: headers.result, termination: headers.other?.Termination }
            : undefined,
        )
      : [];
  const outcomeLabel = ({ kind, color }: OutcomeBadge) =>
    `${t(color === "white" ? "Fen.White" : "Fen.Black")} · ${
      {
        winner: t("Board.Outcome.Winner"),
        checkmate: t("Board.Outcome.Checkmate"),
        resignation: t("Board.Outcome.Resignation"),
        timeout: t("Board.Outcome.Timeout"),
        loss: t("Board.Outcome.Loss"),
        draw: t("Board.Outcome.Draw"),
      }[kind]
    }`;
  // chessground changes the shapes it is given, so it gets copies.
  if (marks) shapes = shapes.concat(marks.map((shape) => ({ ...shape })));
  // Keep right-drag annotations independent of engine and variation styling.
  shapes = stylizeShapes(shapes, orientation);
  if (!awaitingMove && currentNode.shapes.length > 0) {
    shapes = shapes.concat(stylizeShapes(currentNode.shapes, orientation, true));
  }

  // CookieBoard: after a blunder, the opponent's best reply is shown straight away
  // (chess.com's red arrow), without opening the explanation.
  if (blunderReply && blunderReply.length >= 4) {
    const from = blunderReply.slice(0, 2) as Key;
    const to = blunderReply.slice(2, 4) as Key;
    // The target square is marked too, unless it is the blunder's own square, which
    // keeps the blunder color.
    const dest = getMoveDestination(currentNode);
    const moved: string[] = currentNode.move ? chessgroundMove(currentNode.move) : [];
    if (dest !== undefined) moved.push(makeSquare(dest)!);
    if (!moved.includes(to)) {
      shapes.push({
        orig: to,
        below: true,
        customSvg: { html: squareHighlightSvg(ARROW_COLORS.orange, 0.5), center: "orig" },
      });
    }
    shapes.push(styledArrow(from, to, orientation, ARROW_COLORS.red));
  }

  // CookieBoard: classification mark in the top-right corner of the destination square.
  // Hidden while the badge animation plays (its last frame is this badge).
  const [badgeAnimating, setBadgeAnimating] = useState(false);
  // Badge: the report classification, else the official icon for the move's NAG.
  const destination = getMoveDestination(currentNode);
  // A result owns its king's corner. Elsewhere only show a verified report grade.
  const badgeClassification = outcomes.length
    ? outcomes.some((badge) => badge.square === destination)
      ? null
      : (currentClassification ?? null)
    : (currentClassification ?? nagClassification(currentNode.annotations[0]));
  // A move being classified live shows a spinner where its badge will go.
  const analysingCurrent =
    !badgeClassification &&
    outcomes.length === 0 &&
    reportState.livePending === classificationKey(currentNode.halfMoves, currentNode.fen);
  const classificationSquare = badgeClassification || analysingCurrent ? destination : undefined;
  // The badge is an image over the board (BoardBadge); the 3D board keeps it as a shape.
  const showBadge = !awaitingMove && !!badgeClassification && !badgeAnimating;
  if (
    is3d &&
    !awaitingMove &&
    badgeClassification &&
    !badgeAnimating &&
    classificationSquare !== undefined
  ) {
    shapes = shapes.concat({
      orig: makeSquare(classificationSquare)!,
      customSvg: {
        html: badgeOnTop(classificationBoardSvg(badgeClassification), shapes),
        center: "orig",
      },
    });
  } else if (is3d && !awaitingMove && analysingCurrent && classificationSquare !== undefined) {
    shapes = shapes.concat({
      orig: makeSquare(classificationSquare)!,
      customSvg: { html: badgeOnTop(analysingBoardSvg(), shapes), center: "orig" },
    });
  }

  if (is3d) {
    for (const badge of outcomes) {
      const { square } = badge;
      const screen = orientation === "white" ? square : 63 - square;
      shapes.push({
        orig: makeSquare(square)!,
        customSvg: {
          html: outcomeBadgeShape(badge, screen % 8 === 7, screen >= 56),
          center: "orig",
        },
      });
    }
  }

  if (tactic) shapes = tacticShapes(tactic, orientation);
  if (hover) shapes = [];

  // Custom shapes over the pieces (arrows) go to one board-sized SVG (ShapeOverlay);
  // the 3D board keeps them in chessground, which follows its perspective.
  const overlayShapes = is3d ? [] : shapes.filter((s) => s.customSvg && !s.below);
  if (!is3d) shapes = shapes.filter((s) => !(s.customSvg && !s.below));
  // Square highlights become classes on chessground's squares (no SVG, no seam).
  const squareClasses = new Map<Key, string>();
  if (!is3d) {
    shapes = shapes.filter((s) => {
      const name = squareHighlightOf(s);
      if (!name) return true;
      const prev = squareClasses.get(s.orig);
      squareClasses.set(s.orig, prev ? `${prev} cb-hl-${name}` : `cb-hl-${name}`);
      return false;
    });
  }

  const hasClock =
    whiteTime !== undefined ||
    blackTime !== undefined ||
    !!headers.time_control ||
    !!headers.white_time_control ||
    !!headers.black_time_control;

  const practiceLock = !!practicing && !deck.positions.find((c) => c.fen === currentNode.fen);

  const movableColor: "white" | "black" | "both" | undefined = useMemo(() => {
    return practiceLock
      ? undefined
      : editingMode
        ? "both"
        : match(movable)
            .with("white", () => "white" as const)
            .with("black", () => "black" as const)
            // Both colors can be picked up and dragged (chess.com-style); only the side to
            // move has dests, so the other side's pieces snap back when dropped.
            .with("turn", () => "both" as const)
            .with("both", () => "both" as const)
            .with("none", () => undefined)
            .exhaustive();
  }, [practiceLock, editingMode, movable, turn]);

  const [enableBoardScroll] = useAtom(enableBoardScrollAtom);
  const [snapArrows] = useAtom(snapArrowsAtom);
  const showComments = useAtomValue(currentShowCommentsAtom);

  const setBoardFen = useCallback(
    (fen: string) => {
      if (!fen || !editingMode) {
        return;
      }
      const newFen = `${fen} ${currentNode.fen.split(" ").slice(1).join(" ")}`;

      if (newFen !== currentNode.fen) {
        setFen(newFen);
      }
    },
    [editingMode, currentNode, setFen],
  );

  useHotkeys(keyMap.TOGGLE_EVAL_BAR.keys, () => setEvalOpen((e) => !e));

  const square = destination;

  const lastMove =
    currentNode.move && square !== undefined
      ? [chessgroundMove(currentNode.move)[0], makeSquare(square)!]
      : undefined;

  // The last move's squares take its classification color. As a class set in the same
  // update as the last move itself, the color lands with the move (a wrapper attribute
  // changed a frame earlier and briefly painted the previous move's squares).
  const shownClassification =
    !hover && !tactic && !awaitingMove && !editingMode ? badgeClassification : null;
  if (shownClassification && lastMove) {
    for (const key of lastMove as Key[]) {
      const prev = squareClasses.get(key);
      const cls = `cb-cls-${shownClassification}`;
      squareClasses.set(key, prev ? `${prev} ${cls}` : cls);
    }
  }

  const topPlayer = orientation === "white" ? headers.black : headers.white;
  const bottomPlayer = orientation === "white" ? headers.white : headers.black;

  return (
    <>
      <Box w="100%" h="100%" style={{ containerType: "size" }}>
        <Box
          style={{
            display: "flex",
            flexDirection: "column",
            width: "100%",
            height: "100%",
            gap: "0.5rem",
            flexWrap: "nowrap",
            // Visible: the classification badge and its animation stick out of the
            // board on the h-file and the 8th rank, like chess.com.
            overflow: "visible",
            margin: "0 auto",
            maxWidth: `calc(100cqh - 2 * ${BAR_HEIGHT} - 1rem - ${controls ? CONTROLS_HEIGHT : "0rem"} + 25px + var(--mantine-spacing-sm))`,
          }}
        >
          <BoardBar
            name={topPlayer}
            rating={orientation === "white" ? headers.black_elo : headers.white_elo}
            onNameClick={() => {
              if (orientation === "white") {
                setBlackFideOpen(true);
              } else {
                setWhiteFideOpen(true);
              }
            }}
            height={BAR_HEIGHT}
          >
            <ShowMaterial
              fen={boardFen}
              color={orientation === "white" ? "black" : "white"}
              mode={materialDisplay}
            />
            {hasClock && (
              <Clock
                color={orientation === "black" ? "white" : "black"}
                turn={turn}
                whiteTime={whiteTime}
                blackTime={blackTime}
              />
            )}
          </BoardBar>
          <Group
            style={{
              position: "relative",
              flexWrap: "nowrap",
              flex: 1,
              minHeight: 0,
            }}
            gap="sm"
          >
            {!previewing &&
              showComments &&
              outcomes.length === 0 &&
              !badgeClassification &&
              currentNode.annotations.length > 0 &&
              currentNode.move &&
              square !== undefined && (
                <Box pl="2.5rem" w="100%" h="100%" pos="absolute">
                  <Box pos="relative" w="100%" h="100%">
                    <AnnotationHint
                      orientation={orientation}
                      square={square}
                      annotation={currentNode.annotations[0]}
                    />
                  </Box>
                </Box>
              )}
            <Box
              h="100%"
              style={{
                width: 25,
              }}
            >
              {!evalOpen && evaluation?.shown !== false && (
                <Center h="100%" w="100%">
                  <ActionIcon
                    size="1rem"
                    onClick={() => setEvalOpen(true)}
                    onContextMenu={(e) => {
                      setEvalOpen(true);
                      e.preventDefault();
                    }}
                  >
                    <IconChevronRight />
                  </ActionIcon>
                </Center>
              )}
              {evalOpen && evaluation?.shown !== false && (
                <EvalBar score={boardScore ?? null} orientation={orientation} />
              )}
            </Box>
            <Box
              className={`${classes.chessboard} ${is3d ? "is3d" : ""}`}
              data-explore={
                (analysisBoard && !practicing && !editingMode && inVariation) || undefined
              }
              data-board-frame=""
              ref={boardRef}
              onClick={() => {
                if (tactic) {
                  setPreview(null);
                  return;
                }
                // A left click on the board clears the user's arrows and highlights
                // (engine arrows are auto shapes and stay).
                clearShapes();
              }}
              onWheel={(e) => {
                if (enableBoardScroll) {
                  if (e.deltaY > 0) {
                    goToNext();
                  } else {
                    goToPrevious();
                  }
                }
              }}
            >
              <PromotionModal
                pendingMove={pendingMove}
                cancelMove={() => setPendingMove(null)}
                confirmMove={(p) => {
                  if (pendingMove) {
                    makeMove({
                      from: pendingMove.from,
                      to: pendingMove.to,
                      promotion: p,
                    });
                  }
                }}
                turn={turn}
                orientation={orientation}
              />

              <Chessground
                key={tactic ? "preview" : hover ? "line" : "position"}
                viewOnly={previewing}
                ref={cgRef}
                onPremove={makeMove}
                setBoardFen={setBoardFen}
                orientation={orientation}
                fen={boardFen}
                animation={{ enabled: !editingMode }}
                coordinates={showCoordinates !== "no"}
                coordinatesOnSquares={showCoordinates === "all"}
                movable={{
                  free: editingMode,
                  color: movableColor,
                  dests:
                    editingMode || viewOnly
                      ? undefined
                      : disableVariations && currentNode.children.length > 0
                        ? undefined
                        : dests,
                  showDests,
                  events: {
                    after(orig, dest, metadata) {
                      if (!editingMode) {
                        const from = parseSquare(orig)!;
                        const to = parseSquare(dest)!;

                        if (pos) {
                          if (
                            pos.board.get(from)?.role === "pawn" &&
                            ((dest[1] === "8" && turn === "white") ||
                              (dest[1] === "1" && turn === "black"))
                          ) {
                            if (autoPromote && !metadata.ctrlKey) {
                              makeMove({
                                from,
                                to,
                                promotion: "queen",
                              });
                            } else {
                              setPendingMove({
                                from,
                                to,
                              });
                            }
                          } else {
                            makeMove({
                              from,
                              to,
                            });
                          }
                        }
                      }
                    },
                  },
                }}
                events={{
                  select: (key) => {
                    if (editingMode && selectedPiece) {
                      const square = parseSquare(key);
                      if (square) {
                        const setup = parseFen(currentNode.fen).unwrap();
                        setup.board.set(square, selectedPiece);
                        setFen(makeFen(setup));
                      }
                    }
                  },
                }}
                turnColor={turn}
                check={false}
                lastMove={
                  moveHighlight && !editingMode
                    ? hover
                      ? [hover.from, hover.to]
                      : tactic
                        ? [tactic.from, tactic.to]
                        : lastMove
                    : undefined
                }
                highlight={{ lastMove: true, check: true, custom: squareClasses }}
                premovable={{
                  enabled:
                    enablePremoves &&
                    !editingMode &&
                    !viewOnly &&
                    !inVariation &&
                    currentNode.children.length === 0,
                }}
                draggable={{
                  enabled: true,
                  deleteOnDropOff: editingMode,
                }}
                drawable={{
                  enabled: !previewing,
                  visible: true,
                  defaultSnapToValidMove: snapArrows,
                  autoShapes: shapes,
                  // The node keeps the user's shapes (setShapes toggles the one just drawn).
                  // Clear chessground's own list so each onChange carries only that shape:
                  // otherwise a shape drawn on another position came first and the new
                  // arrow was lost.
                  shapes: [],
                  brushes: {
                    ...DRAWING_BRUSHES,
                    variation: {
                      key: "v",
                      color: "#9b59b6",
                      opacity: 0.8,
                      lineWidth: 10,
                    },
                  } as unknown as DrawBrushes,
                  onChange: (shapes) => {
                    setShapes(shapes);
                  },
                }}
              />
              {!is3d && (
                <ShapeOverlay
                  shapes={overlayShapes}
                  orientation={orientation}
                  containerRef={boardRef}
                />
              )}
              {!is3d && !previewing && (
                <BoardBadge
                  classification={showBadge ? badgeClassification : null}
                  analysing={!awaitingMove && analysingCurrent}
                  square={classificationSquare}
                  orientation={orientation}
                  containerRef={boardRef}
                />
              )}
              {!is3d && (
                <GameOutcomeBadges
                  badges={outcomes}
                  orientation={orientation}
                  describe={outcomeLabel}
                  positionKey={currentNode.fen}
                />
              )}
              <BadgeAnimation
                classification={awaitingMove || previewing ? null : badgeClassification}
                square={classificationSquare}
                orientation={orientation}
                nodeKey={`${currentNode.halfMoves}|${currentNode.fen}`}
                onPlayingChange={setBadgeAnimating}
                boardRef={boardRef}
              />
            </Box>
          </Group>
          <BoardBar
            name={bottomPlayer}
            rating={orientation === "white" ? headers.white_elo : headers.black_elo}
            onNameClick={() => {
              if (orientation === "white") {
                setWhiteFideOpen(true);
              } else {
                setBlackFideOpen(true);
              }
            }}
            height={BAR_HEIGHT}
          >
            {error && (
              <Text ta="center" c="red">
                {t(chessopsError(error))}
              </Text>
            )}

            {!previewing && moveInput && <MoveInput currentNode={currentNode} />}

            <ShowMaterial fen={boardFen} color={orientation} mode={materialDisplay} />
            {hasClock && (
              <Clock color={orientation} turn={turn} whiteTime={whiteTime} blackTime={blackTime} />
            )}
          </BoardBar>
          {controls}
        </Box>
      </Box>
      <FideInfo opened={whiteFideOpen} setOpened={setWhiteFideOpen} name={headers.white} />
      <FideInfo opened={blackFideOpen} setOpened={setBlackFideOpen} name={headers.black} />
    </>
  );
}

export default memo(Board);
