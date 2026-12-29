import layout from "@/components/boards/BoardFrame.module.css";
import { GameOutcomeBadges } from "@/components/boards/GameOutcomeBadges";
import { gameOutcomeBadges } from "@/utils/gameOutcome";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import {
  Box,
  Button,
  Group,
  Loader,
  Portal,
  Stack,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconArrowRight,
  IconBulb,
  IconCheck,
  IconDice5,
  IconRefresh,
  IconTarget,
  IconTrophy,
} from "@tabler/icons-react";
import { makeSquare, type NormalMove, parseSquare } from "chessops";
import { chessgroundDests, chessgroundMove } from "chessops/compat";
import { makeSan } from "chessops/san";
import equal from "fast-deep-equal";
import { useAtom, useAtomValue } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { type CSSProperties, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { ENGINE_ARROW_COLORS, ENGINE_ARROW_OPACITY, styledArrow } from "@/chessground/arrows";
import { Chessground, type ChessgroundRef } from "@/chessground/Chessground";
import { ControlButton } from "@/components/boards/BoardControls";
import controls from "@/components/boards/BoardControls.module.css";
import { moveHighlightAtom, showCoordinatesAtom, showDestsAtom } from "@/state/atoms";
import classes from "@/styles/Chessboard.module.css";
import { positionFromFen } from "@/utils/chessops";
import { loadMateTable } from "@/utils/loadMateTable";
import { bestAttack, bestDefence, type MateTable, movesToMate } from "@/utils/mateTable";
import {
  DRILLS,
  type DrillId,
  getTrainOutcome,
  randomPosition,
  type TrainOutcome,
} from "@/utils/train";
import { treeIteratorMainLine } from "@/utils/treeReducer";
import GameNotation from "../common/GameNotation";
import MoveControls from "../common/MoveControls";
import PieceComponent from "../common/Piece";
import { TreeStateContext } from "../common/TreeStateContext";
import OpeningTrain from "./OpeningTrain";
import styles from "./Train.module.css";
import { BoardPanel, PanelContent, PanelMoves, PanelScroll } from "@/components/boards/BoardPanel";
import { TrainModeSwitch, trainModeFamily } from "./TrainModeSwitch";

/** The king answers at once: this short wait lets the user see their own move first. */
const REPLY_MS = 350;

type Selection = {
  drill: DrillId;
  /** Index in the drill's list, or null for a random start. */
  index: number | null;
  fen: string;
};

const selectionFamily = atomFamily((tab: string) =>
  atomWithStorage<Selection>(`train-selection-${tab}`, {
    drill: "kqk",
    index: 0,
    fen: DRILLS.kqk.positions[0],
  }),
);

const helpAtom = atomWithStorage<boolean>("train-help", false);

/** Fewest moves the user needed to mate, by "drill-index" (hand-picked starts only). */
const solvedAtom = atomWithStorage<Record<string, number>>("train-solved", {});

/** The corners where a bishop and knight mate: those of the bishop's color. */
function matingCorners(fen: string): [string, string] {
  const [pos] = positionFromFen(fen);
  const bishop = pos?.board.bishop.first();
  const dark = bishop === undefined || ((bishop & 7) + (bishop >> 3)) % 2 === 0;
  return dark ? ["a1", "h8"] : ["a8", "h1"];
}

function MateTrain({ id }: { id: string }) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const root = useStore(store, (s) => s.root);
  const position = useStore(store, (s) => s.position);
  const setFen = useStore(store, (s) => s.setFen);
  const setResult = useStore(store, (s) => s.setResult);
  const makeMove = useStore(store, (s) => s.makeMove);
  const appendMove = useStore(store, (s) => s.appendMove);
  const deleteMove = useStore(store, (s) => s.deleteMove);

  const [selection, setSelection] = useAtom(selectionFamily(id));
  const [help, setHelp] = useAtom(helpAtom);
  const moveHighlight = useAtomValue(moveHighlightAtom);
  const showDests = useAtomValue(showDestsAtom);
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const [solved, setSolved] = useAtom(solvedAtom);
  const cgRef = useRef<ChessgroundRef>(null);
  const drill = DRILLS[selection.drill];
  const [loaded, setLoaded] = useState<{ drill: DrillId; table: MateTable } | null>(null);
  const [failed, setFailed] = useState(false);
  /** Restarting a position also tries again to prepare a table that failed. */
  const [attempt, setAttempt] = useState(0);
  const table = loaded?.drill === drill.id ? loaded.table : null;

  useEffect(() => {
    let cancelled = false;
    loadMateTable(drill.pieces)
      .then((solved) => {
        if (cancelled) return;
        setLoaded({ drill: drill.id, table: solved });
        setFailed(false);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [drill, attempt]);

  // Load the selected start into the tab's tree when it is not there yet.
  useEffect(() => {
    if (root.fen !== selection.fen) {
      setFen(selection.fen);
      setResult("*");
    }
  }, [root.fen, selection.fen, setFen, setResult]);

  const mainLine = useMemo(() => Array.from(treeIteratorMainLine(root)), [root]);
  const end = mainLine[mainLine.length - 1];
  const endFen = end.node.fen;
  const fens = useMemo(() => mainLine.map((n) => n.node.fen), [mainLine]);
  const outcome: TrainOutcome | null = useMemo(() => getTrainOutcome(fens), [fens]);
  const endTurn = endFen.split(" ")[1] === "w" ? "white" : "black";
  const atEnd = equal(position, end.position);
  const userMoves = mainLine.filter((n) => n.node.move && n.node.fen.split(" ")[1] === "b").length;

  const currentNode = mainLine.find((n) => equal(n.position, position))?.node ?? end.node;
  const [pos] = positionFromFen(currentNode.fen);

  // The lone king answers every move with its toughest defence.
  const replyRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!table || outcome || endTurn !== "black" || root.fen !== selection.fen) return;
    replyRef.current = window.setTimeout(() => {
      const move = bestDefence(table, endFen);
      if (move) appendMove({ payload: { from: move.from, to: move.to }, opponent: true });
    }, REPLY_MS);
    return () => window.clearTimeout(replyRef.current);
  }, [table, outcome, endTurn, endFen, root.fen, selection.fen, appendMove]);

  const bestPossible = useMemo(
    () => (table ? movesToMate(table, selection.fen) : null),
    [table, selection.fen],
  );
  const best = useMemo(
    () => (table && !outcome && endTurn === "white" ? bestAttack(table, endFen) : null),
    [table, outcome, endTurn, endFen],
  );
  /** White still has the pieces, but can no longer force the mate. */
  const winLost = !!table && !outcome && endTurn === "white" && best === null;
  const hint = help ? best : null;
  const [endPos] = positionFromFen(endFen);
  const hintShapes: DrawShape[] =
    hint && atEnd
      ? [
          styledArrow(
            makeSquare(hint.from) as Key,
            makeSquare(hint.to) as Key,
            "white",
            ENGINE_ARROW_COLORS[0],
            "primary",
            ENGINE_ARROW_OPACITY,
          ),
        ]
      : [];

  useEffect(() => {
    if (outcome !== "checkmate" || selection.index === null) return;
    const key = `${selection.drill}-${selection.index}`;
    setSolved((prev) =>
      prev[key] !== undefined && prev[key] <= userMoves ? prev : { ...prev, [key]: userMoves },
    );
  }, [outcome, selection.drill, selection.index, userMoves, setSolved]);

  function select(next: Selection) {
    window.clearTimeout(replyRef.current);
    cgRef.current?.cancelPremove();
    setSelection(next);
    setFen(next.fen);
    setResult("*");
  }

  function selectIndex(drill: DrillId, index: number) {
    select({ drill, index, fen: DRILLS[drill].positions[index] });
  }

  function selectRandom(drill: DrillId) {
    if (!table) return;
    const wins = (fen: string) => movesToMate(table, fen) !== null;
    select({ drill, index: null, fen: randomPosition(drill, wins) });
  }

  function restart() {
    if (failed) setAttempt((n) => n + 1);
    select({ ...selection });
  }

  function nextPosition() {
    const list = DRILLS[selection.drill].positions;
    if (selection.index === null) {
      selectRandom(selection.drill);
    } else {
      selectIndex(selection.drill, (selection.index + 1) % list.length);
    }
  }

  function takeBack() {
    // Undo the user's last move (and the king's reply to it).
    let i = mainLine.length - 1;
    while (i > 0 && mainLine[i].node.fen.split(" ")[1] !== "b") i--;
    if (i <= 0) return;
    window.clearTimeout(replyRef.current);
    cgRef.current?.cancelPremove();
    deleteMove(mainLine[i].position);
    setResult("*");
  }

  function playUserMove(move: NormalMove) {
    if (!pos) return;
    makeMove({ payload: move, mainline: true });
  }

  const userTurn = endTurn === "white";
  const dests = pos && userTurn ? chessgroundDests(pos) : new Map();
  // Until the king answers, the user's pieces stay movable: chessground queues
  // the move as a premove (turnColor is black).
  const canMove = atEnd && !outcome;
  const corners = matingCorners(endFen);

  const status = (() => {
    if (outcome === "checkmate") {
      return {
        color: "var(--cb-success)",
        icon: <IconTrophy size={18} />,
        title: t("Train.Result.Checkmate"),
        text:
          bestPossible !== null && userMoves <= bestPossible
            ? t("Train.Result.CheckmateBest", { count: userMoves })
            : bestPossible !== null
              ? t("Train.Result.CheckmateMoves", { count: userMoves, best: bestPossible })
              : t("Train.Result.CheckmateMovesNoBest", { count: userMoves }),
      };
    }
    if (outcome) {
      return {
        color: "var(--cb-error)",
        icon: <IconAlertTriangle size={18} />,
        title: t(`Train.Result.${outcome[0].toUpperCase()}${outcome.slice(1)}`),
        text: t("Train.Result.DrawHint"),
      };
    }
    if (failed) {
      return {
        color: "var(--cb-error)",
        icon: <IconAlertTriangle size={18} />,
        title: t("Train.TableFailed"),
        text: t("Train.TableFailed.Desc"),
      };
    }
    if (winLost) {
      return {
        color: "var(--cb-warning)",
        icon: <IconAlertTriangle size={18} />,
        title: t("Train.WinLost"),
        text: t("Train.WinLost.Desc"),
      };
    }
    return {
      color: "var(--cb-caramel)",
      icon: <IconTarget size={18} />,
      title: t("Train.YourMove"),
      text: t(`Train.Tip.${drill.id}`, { corner1: corners[0], corner2: corners[1] }),
    };
  })();

  const solvedCount = (d: DrillId) =>
    DRILLS[d].positions.filter((_, i) => solved[`${d}-${i}`] !== undefined).length;

  return (
    <>
      <Portal target="#left" style={{ height: "100%" }}>
        <Box className={layout.stage}>
          <div className={layout.frame}>
            <Box className={classes.chessboard} data-board-frame="">
              <Chessground
                ref={cgRef}
                onPremove={playUserMove}
                animation={{ enabled: true }}
                coordinates={showCoordinates !== "no"}
                coordinatesOnSquares={showCoordinates === "all"}
                orientation="white"
                drawable={{
                  enabled: true,
                  visible: true,
                  autoShapes: hintShapes,
                }}
                movable={{
                  free: false,
                  color: canMove ? "white" : undefined,
                  dests,
                  showDests,
                  events: {
                    after: (orig, dest) => {
                      playUserMove({ from: parseSquare(orig)!, to: parseSquare(dest)! });
                    },
                  },
                }}
                premovable={{ enabled: canMove }}
                lastMove={
                  moveHighlight && currentNode.move ? chessgroundMove(currentNode.move) : undefined
                }
                turnColor={pos?.turn ?? "white"}
                fen={currentNode.fen}
                check={pos?.isCheck() ? pos.turn : false}
              />
              {atEnd && outcome === "checkmate" && pos && (
                <GameOutcomeBadges
                  badges={gameOutcomeBadges(pos)}
                  orientation="white"
                  describe={({ color, kind }) =>
                    `${t(color === "white" ? "Fen.White" : "Fen.Black")} · ${t(kind === "winner" ? "Board.Outcome.Winner" : "Board.Outcome.Checkmate")}`
                  }
                  positionKey={currentNode.fen}
                />
              )}
            </Box>
            <div className={layout.tools}>
              <div className={controls.row}>
                <ControlButton
                  icon={<IconArrowBackUp size={17} />}
                  label={t("Train.TakeBack")}
                  disabled={mainLine.length < 2}
                  onClick={takeBack}
                />
                <ControlButton
                  icon={<IconRefresh size={17} />}
                  label={t("Train.Restart")}
                  onClick={restart}
                />
                <ControlButton
                  icon={<IconBulb size={17} />}
                  label={t("Train.ShowBest")}
                  hint={t("Train.ShowBest.Desc")}
                  active={help}
                  onClick={() => setHelp(!help)}
                />
              </div>
            </div>
          </div>
        </Box>
      </Portal>
      <Portal target="#topRight" style={{ height: "100%" }}>
        <BoardPanel>
          <TrainModeSwitch id={id} />
          <PanelContent>
            <PanelScroll>
              <div className={styles.drills}>
                {Object.values(DRILLS).map((d) => {
                  const pieces = d.pieces.length > 1 ? d.pieces : (["king", ...d.pieces] as const);
                  const done = solvedCount(d.id);
                  const total = d.positions.length;
                  return (
                    <UnstyledButton
                      key={d.id}
                      className={styles.drill}
                      data-active={drill.id === d.id || undefined}
                      aria-pressed={drill.id === d.id}
                      onClick={() => drill.id !== d.id && selectIndex(d.id, 0)}
                    >
                      <span className={styles.drillPieces}>
                        {pieces.map((role, i) => (
                          <PieceComponent key={i} piece={{ role, color: "white" }} size={34} />
                        ))}
                      </span>
                      <span className={styles.drillTitle}>{t(`Train.Drill.${d.id}`)}</span>
                      <span className={styles.drillBar}>
                        <span style={{ width: `${(done / total) * 100}%` }} />
                      </span>
                      <span className={styles.drillMeta}>
                        {done}/{total}
                      </span>
                    </UnstyledButton>
                  );
                })}
              </div>

              <div
                className={styles.status}
                style={{ "--status-color": status.color } as CSSProperties}
              >
                <Group justify="space-between" wrap="nowrap" gap="xs">
                  <div className={styles.statusTitle}>
                    {status.icon}
                    {status.title}
                  </div>
                  <Text size="sm" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                    {!outcome
                      ? t("Train.MoveCount", { n: Math.floor((endPos?.halfmoves ?? 0) / 2) + 1 })
                      : selection.index === null
                        ? t("Train.Random")
                        : t("Train.PositionN", { n: selection.index + 1 })}
                  </Text>
                </Group>
                <Text size="sm" c="dimmed" mt={4}>
                  {status.text}
                </Text>
                {!outcome && !failed && !winLost && (
                  <div className={styles.target}>
                    {!table ? (
                      <>
                        <Loader size={14} color="var(--cb-text-secondary)" />
                        {t("Train.Preparing")}
                      </>
                    ) : hint && endPos ? (
                      <>
                        {t("Train.BestMove")}
                        <Text span fw={700} c="var(--cb-text)">
                          {makeSan(endPos, { from: hint.from, to: hint.to })}
                        </Text>
                        <span className={styles.evalPill}>
                          {t("Train.MateIn", { count: Math.ceil(((hint.plies ?? 0) + 1) / 2) })}
                        </span>
                      </>
                    ) : (
                      bestPossible !== null && t("Train.BestPossible", { count: bestPossible })
                    )}
                  </div>
                )}
              </div>

              <Button
                variant={outcome === "checkmate" ? "filled" : "default"}
                rightSection={<IconArrowRight size={16} />}
                disabled={selection.index === null && !table}
                onClick={nextPosition}
              >
                {t("Train.Next")}
              </Button>
              <Stack gap="xs">
                <Group justify="space-between">
                  <Text size="sm" fw={600}>
                    {t("Train.Positions")}
                  </Text>
                  <Button
                    size="compact-sm"
                    variant="subtle"
                    radius="xl"
                    leftSection={<IconDice5 size={16} />}
                    disabled={!table}
                    onClick={() => selectRandom(drill.id)}
                  >
                    {t("Train.RandomPosition")}
                  </Button>
                </Group>
                <div className={styles.positions}>
                  {drill.positions.map((fen, i) => {
                    const best = solved[`${drill.id}-${i}`];
                    return (
                      <Tooltip
                        key={fen}
                        label={t("Train.SolvedIn", { count: best })}
                        disabled={best === undefined}
                        openDelay={300}
                      >
                        <UnstyledButton
                          className={styles.position}
                          data-active={selection.index === i || undefined}
                          data-solved={best !== undefined || undefined}
                          onClick={() => selectIndex(drill.id, i)}
                        >
                          {i + 1}
                          {best !== undefined && (
                            <span className={styles.solvedMark}>
                              <IconCheck size={10} stroke={3} />
                            </span>
                          )}
                        </UnstyledButton>
                      </Tooltip>
                    );
                  })}
                </div>
              </Stack>
            </PanelScroll>
          </PanelContent>
          <PanelMoves>
            <GameNotation analysisBoard />
            <MoveControls readOnly />
          </PanelMoves>
        </BoardPanel>
      </Portal>
    </>
  );
}

function Train({ id }: { id: string }) {
  const mode = useAtomValue(trainModeFamily(id));
  return mode === "openings" ? <OpeningTrain id={id} /> : <MateTrain id={id} />;
}

export default Train;
