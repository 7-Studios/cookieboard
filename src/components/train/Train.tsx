import { GameOutcomeBadges } from "@/components/boards/GameOutcomeBadges";
import { gameOutcomeBadges } from "@/utils/gameOutcome";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import {
  Alert,
  Box,
  Button,
  Group,
  Loader,
  Paper,
  Portal,
  ScrollArea,
  Stack,
  Switch,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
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
import { Link } from "@tanstack/react-router";
import { makeSquare, type NormalMove, parseSquare, parseUci } from "chessops";
import { chessgroundDests, chessgroundMove } from "chessops/compat";
import equal from "fast-deep-equal";
import { atom, useAtom, useAtomValue } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { type CSSProperties, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { type BestMoves, commands, type ScoreValue } from "@/bindings";
import { ENGINE_ARROW_COLORS, ENGINE_ARROW_OPACITY, styledArrow } from "@/chessground/arrows";
import { Chessground, type ChessgroundRef } from "@/chessground/Chessground";
import { enginesAtom, moveHighlightAtom, showCoordinatesAtom, showDestsAtom } from "@/state/atoms";
import classes from "@/styles/Chessboard.module.css";
import { positionFromFen } from "@/utils/chessops";
import type { LocalEngine } from "@/utils/engines";
import {
  DRILLS,
  type DrillId,
  getTrainOutcome,
  pickTrainEngine,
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
import { TrainModeSwitch, trainModeFamily } from "./TrainModeSwitch";

/** Engine time for the defending king's reply and for the help line. */
const DEFENCE_MS = 400;
const HELP_MS = 1000;
/** Longer for the start position: its mate distance is the "best possible" target. */
const START_MS = 2500;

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

/** Best line per FEN, shared by the hint and the "best possible" target. */
const analysisCacheAtom = atom(new Map<string, BestMoves>());

let runCounter = 0;

async function bestLine(
  engine: LocalEngine,
  tab: string,
  fen: string,
  ms: number,
  signal: { cancelled: boolean; id?: string },
): Promise<BestMoves | null> {
  const id = `train_${tab}_${++runCounter}`;
  signal.id = id;
  // Short searches of three-piece positions: a few threads and a small hash
  // are plenty, and a big hash (e.g. 4 GB) would be allocated on every move.
  const settings = (engine.settings ?? [])
    .filter((s) => s.name !== "Threads" && s.name !== "Hash")
    .map((s) => ({ name: s.name, value: s.value?.toString() ?? "" }));
  settings.push({ name: "Threads", value: "2" }, { name: "Hash", value: "64" });
  const res = await commands.analyzeGame(
    id,
    engine.path,
    { t: "Time", c: ms },
    {
      fen,
      moves: [],
      reversed: false,
      annotateNovelties: false,
      referenceDb: null,
      earlyStop: false,
    },
    settings,
  );
  if (signal.cancelled || res.status !== "ok") return null;
  return res.data[0]?.best[0] ?? null;
}

function cancel(signal: { cancelled: boolean; id?: string }) {
  signal.cancelled = true;
  if (signal.id) commands.cancelAnalysis(signal.id);
}

function formatScore(score: ScoreValue | undefined, t: TFunction) {
  if (!score) return "";
  if (score.type === "mate") {
    if (score.value === 0) return "#";
    return score.value > 0
      ? t("Train.MateIn", { count: score.value })
      : t("Train.MatedIn", { count: -score.value });
  }
  const pawns = score.value / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(2)}`;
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
  const [cache, setCache] = useAtom(analysisCacheAtom);
  const engines = useAtomValue(enginesAtom);
  const engine = useMemo(() => pickTrainEngine(engines), [engines]);
  const moveHighlight = useAtomValue(moveHighlightAtom);
  const showDests = useAtomValue(showDestsAtom);
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const [solved, setSolved] = useAtom(solvedAtom);
  const cgRef = useRef<ChessgroundRef>(null);
  const [thinking, setThinking] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);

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

  // The defending king (Stockfish) answers every move of the user.
  const defenceRef = useRef<{ cancelled: boolean; id?: string } | null>(null);
  useEffect(() => {
    if (!engine || outcome || endTurn !== "black" || root.fen !== selection.fen) return;
    const signal = { cancelled: false };
    defenceRef.current = signal;
    setThinking(true);
    setEngineError(null);
    bestLine(engine, id, endFen, DEFENCE_MS, signal)
      .then((line) => {
        if (signal.cancelled) return;
        const uci = line?.uciMoves[0];
        const move = uci ? parseUci(uci) : undefined;
        if (!move) {
          setEngineError(t("Train.EngineFailed"));
          return;
        }
        appendMove({ payload: move, opponent: true });
      })
      .catch((e) => !signal.cancelled && setEngineError(String(e)))
      .finally(() => !signal.cancelled && setThinking(false));
    return () => {
      cancel(signal);
      setThinking(false);
    };
  }, [engine, outcome, endTurn, endFen, root.fen, selection.fen, id, appendMove, t]);

  // Stockfish's best line for the user: shown as help, and used once at the
  // start as the "best possible" target.
  const analysedFens = useMemo(() => {
    const list: string[] = [];
    if (!outcome && endTurn === "white" && (help || mainLine.length === 1)) list.push(endFen);
    if (root.fen === selection.fen && !cache.has(root.fen) && !list.includes(root.fen)) {
      list.push(root.fen);
    }
    return list.filter((f) => !cache.has(f));
  }, [outcome, endTurn, help, mainLine.length, endFen, root.fen, selection.fen, cache]);
  const target = analysedFens[0];

  useEffect(() => {
    if (!engine || !target) return;
    const signal = { cancelled: false };
    bestLine(engine, id, target, target === root.fen ? START_MS : HELP_MS, signal).then((line) => {
      if (signal.cancelled || !line) return;
      setCache((prev) => new Map(prev).set(target, line));
    });
    return () => cancel(signal);
  }, [engine, target, id, setCache, root.fen]);

  const startLine = cache.get(root.fen);
  const bestPossible =
    startLine?.score.value.type === "mate" && startLine.score.value.value > 0
      ? startLine.score.value.value
      : null;
  const hint = help && !outcome && endTurn === "white" ? cache.get(endFen) : undefined;
  const hintMove = hint?.uciMoves[0] ? parseUci(hint.uciMoves[0]) : undefined;
  const hintShapes: DrawShape[] =
    hint && hintMove && "from" in hintMove && atEnd
      ? [
          styledArrow(
            makeSquare(hintMove.from) as Key,
            makeSquare(hintMove.to) as Key,
            "white",
            ENGINE_ARROW_COLORS[0],
            "primary",
            ENGINE_ARROW_OPACITY,
          ),
        ]
      : [];

  // A move queued while Stockfish was thinking is played as soon as it answers.
  useEffect(() => {
    if (endTurn === "white" && mainLine.length > 1 && !outcome) {
      cgRef.current?.playPremove();
    }
  }, [endFen, endTurn, mainLine.length, outcome]);

  useEffect(() => {
    if (outcome !== "checkmate" || selection.index === null) return;
    const key = `${selection.drill}-${selection.index}`;
    setSolved((prev) =>
      prev[key] !== undefined && prev[key] <= userMoves ? prev : { ...prev, [key]: userMoves },
    );
  }, [outcome, selection.drill, selection.index, userMoves, setSolved]);

  function select(next: Selection) {
    if (defenceRef.current) cancel(defenceRef.current);
    cgRef.current?.cancelPremove();
    setSelection(next);
    setFen(next.fen);
    setResult("*");
  }

  function selectIndex(drill: DrillId, index: number) {
    select({ drill, index, fen: DRILLS[drill].positions[index] });
  }

  function selectRandom(drill: DrillId) {
    select({ drill, index: null, fen: randomPosition(drill) });
  }

  function restart() {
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
    if (defenceRef.current) cancel(defenceRef.current);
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
  // While Stockfish thinks, the user's pieces stay movable: chessground queues
  // the move as a premove (turnColor is black).
  const canMove = !!engine && atEnd && !outcome;

  const { ref: parentRef, height: parentHeight } = useElementSize();
  const drill = DRILLS[selection.drill];

  const status = (() => {
    if (outcome === "checkmate") {
      return {
        color: "var(--cb-success)",
        icon: <IconTrophy size={18} />,
        title: t("Train.Result.Checkmate"),
        text:
          bestPossible !== null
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
    if (thinking) {
      return {
        color: "var(--cb-text-secondary)",
        icon: <Loader size={14} color="var(--cb-text-secondary)" />,
        title: t("Train.Thinking"),
        text: t("Train.PremoveHint"),
      };
    }
    return {
      color: "var(--cb-caramel)",
      icon: <IconTarget size={18} />,
      title: t("Train.YourMove"),
      text:
        bestPossible !== null ? t("Train.Goal", { count: bestPossible }) : t("Train.GoalNoBest"),
    };
  })();

  const solvedCount = (d: DrillId) =>
    DRILLS[d].positions.filter((_, i) => solved[`${d}-${i}`] !== undefined).length;

  return (
    <>
      <Portal target="#left" style={{ height: "100%" }}>
        <Box w="100%" h="100%" ref={parentRef}>
          <Box className={classes.chessboard} style={{ maxWidth: parentHeight }}>
            <Chessground
              ref={cgRef}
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
              premovable={{ enabled: true }}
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
        </Box>
      </Portal>
      <Portal target="#topRight" style={{ height: "100%" }}>
        <Paper h="100%" withBorder p="md" style={{ overflow: "hidden" }}>
          <ScrollArea h="100%" offsetScrollbars>
            <Stack gap="md">
              <TrainModeSwitch id={id} />
              <div className={styles.drills}>
                {(Object.keys(DRILLS) as DrillId[]).map((d) => (
                  <UnstyledButton
                    key={d}
                    className={styles.drill}
                    data-active={selection.drill === d || undefined}
                    onClick={() => selection.drill !== d && selectIndex(d, 0)}
                  >
                    <div className={styles.drillPieces}>
                      <PieceComponent piece={{ role: "king", color: "white" }} size={34} />
                      <PieceComponent piece={{ role: DRILLS[d].piece, color: "white" }} size={34} />
                    </div>
                    <div>
                      <div className={styles.drillTitle}>{t(`Train.Drill.${d}`)}</div>
                      <div className={styles.drillMeta}>
                        {t("Train.Solved", {
                          solved: solvedCount(d),
                          total: DRILLS[d].positions.length,
                        })}
                      </div>
                    </div>
                  </UnstyledButton>
                ))}
              </div>

              {!engine && (
                <Alert color="yellow" title={t("Train.NoEngine.Title")}>
                  <Text size="sm">
                    {t("Train.NoEngine.Desc")} <Link to="/engines">{t("Train.NoEngine.Link")}</Link>
                  </Text>
                </Alert>
              )}

              <div
                className={styles.status}
                style={{ "--status-color": status.color } as CSSProperties}
              >
                <Group justify="space-between" wrap="nowrap" gap="xs">
                  <div className={styles.statusTitle}>
                    {status.icon}
                    {status.title}
                  </div>
                  <Text size="xs" c="dimmed" fw={600}>
                    {selection.index === null
                      ? t("Train.Random")
                      : t("Train.PositionN", { n: selection.index + 1 })}
                  </Text>
                </Group>
                {status.text && (
                  <Text size="sm" c="dimmed" mt={4}>
                    {status.text}
                  </Text>
                )}
                {engineError && (
                  <Text size="sm" c="red" mt={4}>
                    {engineError}
                  </Text>
                )}
              </div>

              <Group gap="xs" grow>
                <Button
                  variant="default"
                  radius="xl"
                  leftSection={<IconArrowBackUp size={16} />}
                  onClick={takeBack}
                  disabled={mainLine.length < 2}
                >
                  {t("Train.TakeBack")}
                </Button>
                <Button
                  variant="default"
                  radius="xl"
                  leftSection={<IconRefresh size={16} />}
                  onClick={restart}
                >
                  {t("Train.Restart")}
                </Button>
                <Button
                  radius="xl"
                  rightSection={<IconArrowRight size={16} />}
                  onClick={nextPosition}
                >
                  {t("Train.Next")}
                </Button>
              </Group>

              <div className={styles.help}>
                <Group justify="space-between" wrap="nowrap">
                  <Switch
                    checked={help}
                    onChange={(e) => setHelp(e.currentTarget.checked)}
                    label={t("Train.Help")}
                    description={t("Train.Help.Desc")}
                    thumbIcon={<IconBulb size={10} />}
                  />
                  {help && !outcome && (
                    <Group gap="xs" wrap="nowrap">
                      {hint ? (
                        <>
                          <Text size="sm" c="dimmed">
                            {t("Train.BestMove")}{" "}
                            <Text span fw={700} c="var(--cb-text)">
                              {hint.sanMoves[0]}
                            </Text>
                          </Text>
                          <span className={styles.evalPill}>
                            {formatScore(hint.score.value, t)}
                          </span>
                        </>
                      ) : (
                        <Loader size={14} color="var(--cb-text-secondary)" />
                      )}
                    </Group>
                  )}
                </Group>
              </div>
            </Stack>
          </ScrollArea>
        </Paper>
      </Portal>
      <Portal target="#bottomRight" style={{ height: "100%" }}>
        <Stack h="100%" gap="xs">
          <Paper withBorder p="md">
            <Stack gap="sm">
              <Group justify="space-between">
                <span className={styles.sectionLabel}>{t("Train.Positions")}</span>
                <Button
                  size="compact-sm"
                  variant="subtle"
                  radius="xl"
                  leftSection={<IconDice5 size={16} />}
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
          </Paper>
          <Stack flex={1} gap="xs" mih={0}>
            <GameNotation />
            <MoveControls readOnly />
          </Stack>
        </Stack>
      </Portal>
    </>
  );
}

function Train({ id }: { id: string }) {
  const mode = useAtomValue(trainModeFamily(id));
  return mode === "openings" ? <OpeningTrain id={id} /> : <MateTrain id={id} />;
}

export default Train;
