import layout from "@/components/boards/BoardFrame.module.css";
import type { DrawBrushes, DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { ActionIcon, Alert, Box, Button, Group, Loader, Portal, Text } from "@mantine/core";
import {
  IconArrowBackUp,
  IconArrowRight,
  IconArrowsExchange,
  IconBook,
  IconBulb,
  IconChevronLeft,
  IconList,
  IconMicroscope,
  IconPlayerPlay,
  IconPlayerTrackNext,
  IconRefresh,
  IconSwitchVertical,
  IconTarget,
  IconTrophy,
} from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { type Color, makeSquare, makeUci, type NormalMove, parseSquare, parseUci } from "chessops";
import { normalizeMove } from "chessops/chess";
import { chessgroundDests, chessgroundMove } from "chessops/compat";
import { INITIAL_FEN, makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import equal from "fast-deep-equal";
import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { type CSSProperties, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { commands, type ScoreValue } from "@/bindings";
import {
  DRAWING_BRUSHES,
  ENGINE_ARROW_COLORS,
  ENGINE_ARROW_OPACITY,
  styledArrow,
  stylizeShapes,
} from "@/chessground/arrows";
import { Chessground, type ChessgroundRef } from "@/chessground/Chessground";
import { BoardBadge } from "@/components/boards/BoardBadge";
import { ControlButton } from "@/components/boards/BoardControls";
import controls from "@/components/boards/BoardControls.module.css";
import { BoardPanel, PanelContent, PanelMoves, PanelScroll } from "@/components/boards/BoardPanel";
import EvalBar from "@/components/boards/EvalBar";
import { CLASSIFICATION_COLORS } from "@/components/icons/classification/glyphs";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import {
  activeTabAtom,
  currentEvalOpenAtom,
  enginesAtom,
  moveHighlightAtom,
  showCoordinatesAtom,
  showDestsAtom,
  snapArrowsAtom,
  tabsAtom,
} from "@/state/atoms";
import { createTab } from "@/utils/tabs";
import classes from "@/styles/Chessboard.module.css";
import { classificationKey, classifyGame } from "@/utils/classification/classify";
import { CLASSIFICATIONS, type Classification } from "@/utils/classification/types";
import { getMoveDestination } from "@/utils/chess";
import { positionFromFen } from "@/utils/chessops";
import type { LocalEngine } from "@/utils/engines";
import {
  bookKey,
  bookLines,
  formatLine,
  type EngineLine,
  isBadMove,
  type OpeningBook,
  type OpeningLevel,
  pickOpponentMove,
  scoreCp,
  type SessionEnd,
  sessionEnd,
  summarize,
  theoryMoves,
  type UserMoveRecord,
  withSan,
} from "@/utils/openingTrainer";
import { linePositions } from "@/utils/reports/linePositions";
import { getTrainOutcome, pickTrainEngine } from "@/utils/train";
import {
  findTrainOpening,
  findTrainVariation,
  BASE_VARIATION,
  pickTrainVariation,
  TRAIN_OPENINGS,
  type TrainOpening,
} from "@/utils/trainOpenings";
import { treeIteratorMainLine } from "@/utils/treeReducer";
import GameNotation from "../common/GameNotation";
import MoveControls from "../common/MoveControls";
import { TreeStateContext } from "../common/TreeStateContext";
import { type OpeningProgress, OpeningPicker } from "./OpeningPicker";
import own from "./OpeningTrain.module.css";
import styles from "./Train.module.css";
import { TrainModeSwitch } from "./TrainModeSwitch";

/** Engine time per position outside the precomputed book. */
const OPPONENT_MS = 900;
const USER_MS = 700;
/** Lines per position, as in the book. */
const LIVE_LINES = 6;
/**
 * The opponent never answers faster than this, book and theory moves included,
 * so the user sees their own move (and its icon) before the reply.
 */
const OPPONENT_DELAY_MS = 800;
/** Pace of the opening's common first moves, played automatically at the start. */
const PRELUDE_MS = 250;
/** Pace of "Replay the line" while choosing an opening. */
const REPLAY_MS = 550;
/** How long a wrong theory move stays on the board before it is taken back. */
const WRONG_UNDO_MS = 900;

const BOOKS = import.meta.glob<OpeningBook>("../../data/openingBook/*.json", {
  import: "default",
});

type OpeningSelection = {
  opening: string;
  level: OpeningLevel;
  /** Last pick per opening: a variation id, RANDOM_VARIATION or BASE_VARIATION. */
  variations?: Record<string, string>;
};

const selectionFamily = atomFamily((tab: string) =>
  atomWithStorage<OpeningSelection>(`train-opening-${tab}`, {
    opening: TRAIN_OPENINGS[0].id,
    level: "intermediate",
  }),
);

const progressAtom = atomWithStorage<OpeningProgress>("train-opening-progress", {});

type Feedback =
  | { kind: "book"; san: string }
  | {
      kind: "theory-wrong";
      san: string;
      expectedSan: string;
      expectedUci: string;
      /** Position before the wrong move. */
      fen: string;
      /** The wrong move was taken back: the line's move is shown as an arrow. */
      undone: boolean;
    }
  | { kind: "classifying" }
  | {
      kind: "classified";
      ply: number;
      san: string;
      classification: Classification;
      bestSan: string | null;
      /** A bad move pauses the opponent until "Try again" or "Continue". */
      acknowledged: boolean;
    };

type Session = {
  /** Increases on every start; async work of an older session is dropped. */
  id: number;
  /** Choosing an opening (no session on the board). */
  picking: boolean;
  opening: string;
  /** The variation being trained (BASE_VARIATION: original mode) and what the user picked. */
  variation: string;
  choice: string;
  records: Record<number, UserMoveRecord>;
  /** Classifications of the opponent's moves, by ply (board and move list only). */
  opponentMarks: Record<number, Classification>;
  /** Engine evaluation (cp, White's view) of the position after `ply` plies. */
  evals: Record<number, number>;
  hints: number;
  hintFens: string[];
  theoryMisses: number;
  feedback: Feedback | null;
  end: SessionEnd | null;
  /**
   * Test mode: the ply from which the user plays the opponent's moves too. The
   * opening theory no longer applies and the session doesn't end by itself.
   */
  explore: number | null;
};

const sessionFamily = atomFamily((_tab: string) =>
  atom<Session>({
    id: 0,
    picking: true,
    opening: "",
    variation: "",
    choice: BASE_VARIATION,
    records: {},
    opponentMarks: {},
    evals: {},
    hints: 0,
    hintFens: [],
    theoryMisses: 0,
    feedback: null,
    end: null,
    explore: null,
  }),
);

type Signal = { cancelled: boolean; id?: string };
let runCounter = 0;

async function analysePosition(
  engine: LocalEngine,
  tab: string,
  fen: string,
  ms: number,
  signal: Signal,
): Promise<EngineLine[] | null> {
  const id = `opening_${tab}_${++runCounter}`;
  signal.id = id;
  const settings = (engine.settings ?? [])
    .filter((s) => s.name !== "Threads" && s.name !== "Hash" && s.name !== "MultiPV")
    .map((s) => ({ name: s.name, value: s.value?.toString() ?? "" }));
  settings.push({ name: "Threads", value: "4" }, { name: "Hash", value: "128" });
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
      multipv: LIVE_LINES,
    },
    settings,
  );
  if (signal.cancelled || res.status !== "ok") return null;
  return res.data[0]?.best ?? null;
}

function cancel(signal: Signal) {
  signal.cancelled = true;
  if (signal.id) commands.cancelAnalysis(signal.id);
}

function useOpeningBook(id: string): OpeningBook | null {
  const [loaded, setLoaded] = useState<{ id: string; book: OpeningBook } | null>(null);
  useEffect(() => {
    const loader = BOOKS[`../../data/openingBook/${id}.json`];
    if (!loader) return;
    let cancelled = false;
    loader().then((book) => !cancelled && setLoaded({ id, book }));
    return () => {
      cancelled = true;
    };
  }, [id]);
  return loaded?.id === id ? loaded.book : null;
}

function formatEval(cp: number | undefined) {
  if (cp === undefined) return "";
  if (Math.abs(cp) > 50_000) return cp > 0 ? "+M" : "-M";
  const pawns = cp / 100;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(1)}`;
}

function OpeningTrain({ id }: { id: string }) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const root = useStore(store, (s) => s.root);
  const position = useStore(store, (s) => s.position);
  const setFen = useStore(store, (s) => s.setFen);
  const setResult = useStore(store, (s) => s.setResult);
  const makeMove = useStore(store, (s) => s.makeMove);
  const appendMove = useStore(store, (s) => s.appendMove);
  const deleteMove = useStore(store, (s) => s.deleteMove);
  const setLiveClassification = useStore(store, (s) => s.setLiveClassification);
  const setShapes = useStore(store, (s) => s.setShapes);
  const clearShapes = useStore(store, (s) => s.clearShapes);
  const snapArrows = useAtomValue(snapArrowsAtom);

  const [selection, setSelection] = useAtom(selectionFamily(id));
  const [session, setSession] = useAtom(sessionFamily(id));
  const engines = useAtomValue(enginesAtom);
  const engine = useMemo(() => pickTrainEngine(engines), [engines]);
  const moveHighlight = useAtomValue(moveHighlightAtom);
  const showDests = useAtomValue(showDestsAtom);
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const cgRef = useRef<ChessgroundRef>(null);
  const [thinking, setThinking] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [hint, setHint] = useState<{ fen: string; uci: string; san: string } | null>(null);
  const [progress, setProgress] = useAtom(progressAtom);
  const [evalOpen, setEvalOpen] = useAtom(currentEvalOpenAtom);
  const setTabs = useSetAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);
  const recordedSession = useRef<number | null>(null);

  const opening =
    findTrainOpening(session.picking ? selection.opening : session.opening) ?? TRAIN_OPENINGS[0];
  const variation = session.picking ? undefined : findTrainVariation(opening, session.variation);
  const line = variation?.line ?? opening.line;
  const theory = useMemo(() => theoryMoves({ line }), [line]);
  const [flipped, setFlipped] = useState(false);

  // Picking: the board shows the chosen line, at its end unless it is being replayed.
  const choice = selection.variations?.[opening.id] ?? BASE_VARIATION;
  const previewLine = (session.picking && findTrainVariation(opening, choice)?.line) || line;
  const preview = useMemo(
    () => (session.picking ? linePositions(INITIAL_FEN, previewLine) : []),
    [session.picking, previewLine],
  );
  const [replayPly, setReplayPly] = useState<number | null>(null);
  const previewPly = replayPly ?? preview.length;
  useEffect(() => {
    if (replayPly === null) return;
    const timer = setTimeout(
      () => setReplayPly(replayPly < preview.length ? replayPly + 1 : null),
      REPLAY_MS,
    );
    return () => clearTimeout(timer);
  }, [replayPly, preview.length]);
  const book = useOpeningBook(opening.id);
  const userColor: Color = opening.side;
  const playing = !session.picking;

  // A session lives in memory; a tree from elsewhere (mates, an old run) is reset.
  // While picking, the board must be empty: a tree restored with the tab (an
  // earlier run) would otherwise show its moves over the starting position.
  const strayMoves = session.picking && root.children.length > 0;
  useEffect(() => {
    if (root.fen !== INITIAL_FEN || session.id === 0 || strayMoves) {
      setFen(INITIAL_FEN);
      setResult("*");
      if (session.id === 0) setSession((s) => ({ ...s, id: 1, picking: true }));
      else setSession((s) => ({ ...s, picking: true, end: null, feedback: null }));
    }
  }, [root.fen, session.id, strayMoves, setFen, setResult, setSession]);

  const mainLine = useMemo(() => Array.from(treeIteratorMainLine(root)), [root]);
  const end = mainLine[mainLine.length - 1];
  const endFen = end.node.fen;
  const plies = mainLine.length - 1;
  const fens = useMemo(() => mainLine.map((n) => n.node.fen), [mainLine]);
  const outcome = useMemo(() => getTrainOutcome(fens), [fens]);
  const endTurn: Color = endFen.split(" ")[1] === "w" ? "white" : "black";
  const atEnd = equal(position, end.position);
  const explore = playing ? session.explore : null;
  const inTheory = explore === null && plies < theory.length;
  /** First ply of the free phase: evaluations count from here. */
  const freeFrom = explore === null ? theory.length : Math.min(explore, theory.length);
  /** The opening's common first moves, played automatically. */
  const prelude = Math.min(opening.prelude, theory.length);
  const forwarding = playing && explore === null && plies < prelude;
  const opponentColor: Color = opening.side === "white" ? "black" : "white";
  const currentNode = mainLine.find((n) => equal(n.position, position))?.node ?? end.node;
  const shown = session.picking ? preview[previewPly - 1] : undefined;
  const boardFen = shown?.fen ?? currentNode.fen;
  const [pos] = positionFromFen(boardFen);

  // --- Engine and book ------------------------------------------------------

  const liveCache = useRef(new Map<string, Promise<EngineLine[] | null>>());
  const liveResults = useRef(new Map<string, EngineLine[]>());
  const signals = useRef(new Set<Signal>());
  const sessionRef = useRef(session.id);
  sessionRef.current = session.id;

  useEffect(() => {
    const active = signals.current;
    return () => active.forEach(cancel);
  }, []);

  /** Lines of a position: from the book when it has it, else from Stockfish. */
  function peekLines(fen: string): EngineLine[] | null {
    const key = bookKey(fen);
    if (!key) return null;
    const entry = book?.positions[key];
    if (entry) return bookLines(entry, fen);
    return liveResults.current.get(key) ?? null;
  }

  function linesFor(fen: string, ms: number): Promise<EngineLine[] | null> {
    const known = peekLines(fen);
    if (known) return Promise.resolve(known);
    const key = bookKey(fen);
    if (!engine || !key) return Promise.resolve(null);
    const cached = liveCache.current.get(key);
    if (cached) return cached;
    const signal: Signal = { cancelled: false };
    signals.current.add(signal);
    const promise = analysePosition(engine, id, fen, ms, signal)
      .catch(() => null)
      .then((raw) => {
        signals.current.delete(signal);
        const lines = raw ? withSan(raw, fen) : null;
        if (lines?.length) liveResults.current.set(key, lines);
        else liveCache.current.delete(key);
        return lines;
      });
    liveCache.current.set(key, promise);
    return promise;
  }

  function recordEval(ply: number, lines: EngineLine[]) {
    if (!lines[0]) return;
    const cp = scoreCp(lines[0].score.value, "white");
    setSession((s) => (s.evals[ply] === cp ? s : { ...s, evals: { ...s.evals, [ply]: cp } }));
  }

  // --- Session control -------------------------------------------------------

  function cancelAll() {
    signals.current.forEach(cancel);
    signals.current.clear();
    liveCache.current.clear();
    cgRef.current?.cancelPremove();
  }

  function start(openingId: string, choice: string = BASE_VARIATION) {
    const target = findTrainOpening(openingId);
    if (!target) return;
    // A random pick avoids repeating the variation just played.
    const picked = pickTrainVariation(
      target,
      choice,
      session.opening === openingId ? session.variation : undefined,
    );
    cancelAll();
    setReplayPly(null);
    setFlipped(false);
    setSelection((s) => ({
      ...s,
      opening: openingId,
      variations: { ...s.variations, [openingId]: choice },
    }));
    setFen(INITIAL_FEN);
    setResult("*");
    setHint(null);
    setEngineError(null);
    setSession((s) => ({
      id: s.id + 1,
      picking: false,
      opening: openingId,
      variation: picked?.id ?? BASE_VARIATION,
      choice,
      records: {},
      opponentMarks: {},
      evals: {},
      hints: 0,
      hintFens: [],
      theoryMisses: 0,
      feedback: null,
      end: null,
      explore: null,
    }));
  }

  function choose() {
    cancelAll();
    setFen(INITIAL_FEN);
    setResult("*");
    setHint(null);
    setSession((s) => ({
      ...s,
      id: s.id + 1,
      picking: true,
      feedback: null,
      end: null,
      explore: null,
    }));
  }

  /** Takes back the user's move at `ply` (and everything after it). */
  function undoFrom(ply: number) {
    const node = mainLine[ply];
    if (!node) return;
    cgRef.current?.cancelPremove();
    deleteMove(node.position);
    setResult("*");
    setSession((s) => {
      const records = Object.fromEntries(
        Object.entries(s.records).filter(([k]) => Number(k) < ply),
      );
      const evals = Object.fromEntries(Object.entries(s.evals).filter(([k]) => Number(k) < ply));
      const opponentMarks = Object.fromEntries(
        Object.entries(s.opponentMarks).filter(([k]) => Number(k) < ply),
      );
      const explore = s.explore !== null && ply <= s.explore ? null : s.explore;
      return {
        ...s,
        records,
        evals,
        opponentMarks,
        feedback: null,
        end: null,
        explore,
      };
    });
  }

  const feedback = session.feedback;
  /** A bad move waits for "Try again" or "Continue" (shown in place of Hint / Restart). */
  const awaitingChoice =
    feedback?.kind === "classified" && isBadMove(feedback.classification) && !feedback.acknowledged;
  const paused =
    forwarding ||
    feedback?.kind === "classifying" ||
    (feedback?.kind === "theory-wrong" && !feedback.undone) ||
    (feedback?.kind === "classified" &&
      isBadMove(feedback.classification) &&
      !feedback.acknowledged);

  // --- The opening's first moves, played quickly ---------------------------------

  useEffect(() => {
    if (!forwarding || session.end || root.fen !== INITIAL_FEN) return;
    const expected = theory[plies];
    const move = parseUci(expected.uci);
    if (!move) return;
    const timer = setTimeout(
      () => appendMove({ payload: move, opponent: expected.color !== userColor }),
      plies === 0 ? PRELUDE_MS * 2 : PRELUDE_MS,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forwarding, session.end, session.id, plies, root.fen, theory]);

  // --- The opponent ------------------------------------------------------------

  useEffect(() => {
    if (!playing || session.end || outcome || endTurn === userColor || paused) return;
    // In test mode the user plays the opponent's moves.
    if (explore !== null) return;
    if (root.fen !== INITIAL_FEN) return;
    if (inTheory) {
      const expected = theory[plies];
      const move = parseUci(expected.uci);
      const timer = setTimeout(() => {
        if (!move) return;
        appendMove({ payload: move, opponent: true });
        markOpponent(plies + 1, expected.fenBefore, expected.uci, "book", expected.san);
      }, OPPONENT_DELAY_MS);
      return () => clearTimeout(timer);
    }
    let cancelled = false;
    const sessionId = session.id;
    setThinking(true);
    setEngineError(null);
    const started = Date.now();
    linesFor(endFen, OPPONENT_MS)
      .then(async (lines) => {
        if (cancelled || sessionRef.current !== sessionId) return;
        if (!lines?.length) {
          setEngineError(engine ? t("Train.EngineFailed") : t("Train.Openings.NeedEngine"));
          return;
        }
        recordEval(plies, lines);
        const evals = Object.entries({
          ...session.evals,
          [plies]: scoreCp(lines[0].score.value, "white"),
        })
          .map(([k, v]) => [Number(k), v] as const)
          .filter(([k]) => k >= freeFrom && k <= plies)
          .sort((a, b) => a[0] - b[0])
          .map(([, v]) => v);
        const over = explore === null ? sessionEnd({ plies, evals, gameOver: false }) : null;
        if (over) {
          setSession((s) => ({ ...s, end: over }));
          return;
        }
        const pick = pickOpponentMove(lines, endTurn, selection.level);
        const move = pick ? parseUci(pick.uci) : undefined;
        if (!pick || !move) return;
        const wait = OPPONENT_DELAY_MS - (Date.now() - started);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        if (cancelled || sessionRef.current !== sessionId) return;
        appendMove({ payload: move, opponent: true });
        const own = lines.find((l) => l.uciMoves[0] === pick.uci);
        const graded = own
          ? classifyGame({
              initialFen: endFen,
              moves: [pick.uci],
              analysis: [
                { best: lines, novelty: false, is_sacrifice: false },
                {
                  best: [{ score: own.score, uciMoves: [], sanMoves: [] }],
                  novelty: false,
                  is_sacrifice: false,
                },
              ],
            }).moves[0]?.classification
          : undefined;
        markOpponent(plies + 1, endFen, pick.uci, graded ?? "good", pick.san);
      })
      .finally(() => !cancelled && setThinking(false));
    return () => {
      cancelled = true;
      setThinking(false);
    };
    // linesFor/recordEval read the latest book and session through closures.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    playing,
    session.end,
    session.id,
    outcome,
    endTurn,
    userColor,
    paused,
    plies,
    endFen,
    theory,
    root.fen,
    book,
    selection.level,
    inTheory,
    explore,
  ]);

  // The user's positions out of theory are analysed ahead (hint, classification, evaluation).
  useEffect(() => {
    if (!playing || session.end || outcome || endTurn !== userColor || inTheory) return;
    let cancelled = false;
    linesFor(endFen, USER_MS).then((lines) => {
      if (!cancelled && lines?.length) recordEval(plies, lines);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, session.end, outcome, endTurn, userColor, inTheory, endFen, plies, book]);

  // End of the session: 15 full moves, a decided evaluation, or the game over.
  const evalList = useMemo(
    () =>
      Object.entries(session.evals)
        .map(([k, v]) => [Number(k), v] as const)
        .filter(([k]) => k >= freeFrom && k <= plies)
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v),
    [session.evals, freeFrom, plies],
  );
  // In test mode only the end of the game ends the session.
  useEffect(() => {
    if (!playing || session.end || paused) return;
    const over =
      explore === null
        ? sessionEnd({ plies, evals: evalList, gameOver: !!outcome })
        : outcome
          ? "game"
          : null;
    if (over) setSession((s) => ({ ...s, end: over }));
  }, [playing, session.end, paused, plies, evalList, outcome, explore, setSession]);

  // --- The user's moves ----------------------------------------------------------

  /** Grades an opponent's move for the board and the move list. */
  function markOpponent(
    ply: number,
    fenBefore: string,
    uci: string,
    classification: Classification,
    san: string,
  ) {
    const [before] = positionFromFen(fenBefore);
    const move = parseUci(uci);
    if (!before || !move) return;
    before.play(move);
    const fenAfter = makeFen(before.toSetup());
    const color: Color = userColor === "white" ? "black" : "white";
    storeClassification(
      ply,
      { ply, san, classification, accuracy: 100, bestSan: null },
      fenBefore,
      fenAfter,
      uci,
      color,
    );
    setSession((s) => ({ ...s, opponentMarks: { ...s.opponentMarks, [ply]: classification } }));
  }

  function storeClassification(
    ply: number,
    record: UserMoveRecord,
    fenBefore: string,
    fenAfter: string,
    uci: string,
    color: Color = userColor,
  ) {
    setLiveClassification(classificationKey(ply, fenAfter), {
      ply,
      halfMoves: ply,
      color,
      uci,
      san: record.san,
      fenBefore,
      fenAfter,
      classification: record.classification,
      winBefore: null,
      winAfter: null,
      loss: null,
      accuracy: record.accuracy,
      scoreAfter: null,
      bestSan: record.bestSan,
      bestUci: null,
    });
  }

  function playUserMove(move: NormalMove) {
    // In test mode the user plays the opponent's moves too; they are graded the same way.
    const asOpponent = explore !== null && endTurn === opponentColor;
    const [before] = positionFromFen(endFen);
    if (!before || !atEnd || session.end) return;
    const norm = normalizeMove(before, move);
    const uci = makeUci(norm);
    const san = makeSan(before, norm);
    const after = before.clone();
    after.play(norm);
    const fenBefore = endFen;
    const fenAfter = makeFen(after.toSetup());
    const ply = plies + 1;
    const sessionId = session.id;
    setHint(null);

    makeMove({ payload: move, mainline: true });

    if (inTheory && !asOpponent) {
      const expected = theory[plies];
      if (uci === expected.uci) {
        const record: UserMoveRecord = {
          ply,
          san,
          classification: "book",
          accuracy: 100,
          bestSan: san,
        };
        storeClassification(ply, record, fenBefore, fenAfter, uci);
        setSession((s) => ({
          ...s,
          records: { ...s.records, [ply]: record },
          feedback: { kind: "book", san },
        }));
      } else {
        setSession((s) => ({
          ...s,
          theoryMisses: s.theoryMisses + 1,
          feedback: {
            kind: "theory-wrong",
            san,
            expectedSan: expected.san,
            expectedUci: expected.uci,
            fen: fenBefore,
            undone: false,
          },
        }));
        const path = store.getState().position;
        setTimeout(() => {
          if (sessionRef.current !== sessionId) return;
          deleteMove(path);
          setSession((s) =>
            s.feedback?.kind === "theory-wrong"
              ? { ...s, feedback: { ...s.feedback, undone: true } }
              : s,
          );
        }, WRONG_UNDO_MS);
      }
      return;
    }

    setSession((s) => ({ ...s, feedback: { kind: "classifying" } }));
    (async () => {
      const lines = await linesFor(fenBefore, USER_MS);
      if (sessionRef.current !== sessionId) return;
      if (!lines?.length) {
        setEngineError(engine ? t("Train.EngineFailed") : t("Train.Openings.NeedEngine"));
        setSession((s) => ({ ...s, feedback: null }));
        return;
      }
      // The move's own line gives its score; otherwise the position after it is analysed.
      const own = lines.find((l) => l.uciMoves[0] === uci);
      let afterScore: ScoreValue | null = own?.score.value ?? null;
      if (!afterScore && !after.isEnd()) {
        const afterLines = await linesFor(fenAfter, OPPONENT_MS);
        if (sessionRef.current !== sessionId) return;
        afterScore = afterLines?.[0]?.score.value ?? null;
      }
      const result = classifyGame({
        initialFen: fenBefore,
        moves: [uci],
        analysis: [
          { best: lines, novelty: false, is_sacrifice: false },
          {
            best: afterScore ? [{ score: { value: afterScore }, uciMoves: [], sanMoves: [] }] : [],
            novelty: false,
            is_sacrifice: false,
          },
        ],
      });
      const m = result.moves[0];
      const classification: Classification = m?.classification ?? "good";
      const record: UserMoveRecord = {
        ply,
        san,
        classification,
        accuracy: m?.accuracy ?? 100,
        bestSan: lines[0].sanMoves[0] ?? null,
      };
      if (asOpponent) {
        // Not the user's own move: it counts for nothing and never waits for a choice.
        storeClassification(ply, record, fenBefore, fenAfter, uci, opponentColor);
        setSession((s) => ({
          ...s,
          opponentMarks: { ...s.opponentMarks, [ply]: classification },
          feedback: {
            kind: "classified",
            ply,
            san,
            classification,
            bestSan: record.bestSan,
            acknowledged: true,
          },
        }));
        return;
      }
      storeClassification(ply, record, fenBefore, fenAfter, uci);
      setSession((s) => ({
        ...s,
        records: { ...s.records, [ply]: record },
        feedback: {
          kind: "classified",
          ply,
          san,
          classification,
          bestSan: record.bestSan,
          acknowledged: false,
        },
      }));
    })();
  }

  /** Ply of the user's latest move on the main line, or null. */
  const lastUserPly = (() => {
    for (let p = plies; p > prelude; p--) {
      const mover: Color = mainLine[p - 1].node.fen.split(" ")[1] === "w" ? "white" : "black";
      if (mover === userColor) return p;
    }
    return null;
  })();

  /** Takes back the user's latest move (and the opponent's answer). */
  function takeBack() {
    if (lastUserPly === null) return;
    cancelAll();
    setThinking(false);
    setHint(null);
    undoFrom(lastUserPly);
  }

  function tryAgain() {
    if (feedback?.kind !== "classified") return;
    undoFrom(feedback.ply);
  }

  function acknowledge() {
    setSession((s) =>
      s.feedback?.kind === "classified"
        ? { ...s, feedback: { ...s.feedback, acknowledged: true } }
        : s,
    );
  }

  /** Ply of the opponent's latest move, when it is the last move on the board. */
  const replaceablePly =
    playing &&
    !session.end &&
    !outcome &&
    atEnd &&
    !paused &&
    !thinking &&
    endTurn === userColor &&
    plies > prelude
      ? plies
      : null;

  /** Takes back the opponent's last move; the user plays another one in its place. */
  function replaceOpponentMove() {
    if (replaceablePly === null) return;
    cancelAll();
    setThinking(false);
    setHint(null);
    undoFrom(replaceablePly);
    setSession((s) => ({ ...s, explore: s.explore ?? replaceablePly }));
  }

  /** Leaves test mode: back to the position where it started, in training. */
  function backToTraining() {
    if (explore === null) return;
    cancelAll();
    setThinking(false);
    setHint(null);
    undoFrom(explore);
  }

  function showHint() {
    if (!playing || session.end || endTurn !== userColor || !atEnd) return;
    const fen = endFen;
    const count = () =>
      setSession((s) =>
        s.hintFens.includes(fen) ? s : { ...s, hints: s.hints + 1, hintFens: [...s.hintFens, fen] },
      );
    if (inTheory) {
      const expected = theory[plies];
      setHint({ fen, uci: expected.uci, san: expected.san });
      count();
      return;
    }
    linesFor(fen, USER_MS).then((lines) => {
      const best = lines?.[0];
      if (!best) return;
      setHint({ fen, uci: best.uciMoves[0], san: best.sanMoves[0] ?? best.uciMoves[0] });
      count();
    });
  }

  // --- Board ----------------------------------------------------------------------

  const orientation: Color = flipped ? (userColor === "white" ? "black" : "white") : userColor;
  const arrow = (uci: string, color: string): DrawShape | null => {
    const m = parseUci(uci);
    if (!m || !("from" in m)) return null;
    // Castling is stored king-to-rook; the arrow goes to the king's square.
    let to = m.to;
    const [p] = positionFromFen(endFen);
    if (p) {
      const piece = p.board.get(m.from);
      const target = p.board.get(m.to);
      if (piece?.role === "king" && target?.role === "rook" && target.color === piece.color) {
        to = m.to > m.from ? m.from + 2 : m.from - 2;
      }
    }
    return styledArrow(
      makeSquare(m.from) as Key,
      makeSquare(to) as Key,
      orientation,
      color,
      "primary",
      ENGINE_ARROW_OPACITY,
    );
  };

  // The user's own arrows and circles (right click), kept on the move like in analysis.
  const shapes: DrawShape[] = stylizeShapes(currentNode.shapes, orientation, true);
  if (atEnd && hint && hint.fen === endFen) {
    const s = arrow(hint.uci, ENGINE_ARROW_COLORS[0]);
    if (s) shapes.push(s);
  }
  if (atEnd && feedback?.kind === "theory-wrong" && feedback.undone && endFen === feedback.fen) {
    const s = arrow(feedback.expectedUci, ENGINE_ARROW_COLORS[0]);
    if (s) shapes.push(s);
  }
  // Only the latest move on the board carries its icon (user's or opponent's).
  const markOf = (n: (typeof mainLine)[number]["node"]) =>
    session.records[n.halfMoves]?.classification ?? session.opponentMarks[n.halfMoves];
  const currentMark = markOf(currentNode);
  // A wrong theory move shows a Mistake until it is taken back.
  const badge: Classification | null =
    currentMark ??
    (feedback?.kind === "theory-wrong" && !feedback.undone && currentNode.move ? "mistake" : null);
  // While the user's move is being graded, a spinner holds the badge's place.
  const grading = !badge && atEnd && feedback?.kind === "classifying";
  const badgeSquare = badge || grading ? getMoveDestination(currentNode) : undefined;
  const boardBoxRef = useRef<HTMLDivElement>(null);

  const userTurn = endTurn === userColor;
  /** Test mode, the opponent's turn: the user picks its move. */
  const replacing = playing && explore !== null && endTurn === opponentColor;
  const dests = pos && (userTurn || replacing) ? chessgroundDests(pos) : new Map();
  const canMove = playing && !!engine && atEnd && !session.end && !outcome && !paused;

  // --- Panel ----------------------------------------------------------------------

  const lastEval = evalList.length > 0 ? evalList[evalList.length - 1] : undefined;
  const summary = useMemo(() => summarize(Object.values(session.records)), [session.records]);

  // A finished session counts once for its opening's progress.
  useEffect(() => {
    if (!session.end || session.picking || recordedSession.current === session.id) return;
    if (session.explore !== null) return;
    recordedSession.current = session.id;
    const accuracy = summary.accuracy;
    const bump = (prev: OpeningProgress[string] | undefined) => ({
      sessions: (prev?.sessions ?? 0) + 1,
      best:
        accuracy === null
          ? (prev?.best ?? null)
          : prev?.best == null
            ? accuracy
            : Math.max(prev.best, accuracy),
    });
    const variationKey = `${session.opening}/${session.variation}`;
    setProgress((p) => ({
      ...p,
      [session.opening]: bump(p[session.opening]),
      ...(session.variation ? { [variationKey]: bump(p[variationKey]) } : {}),
    }));
  }, [
    session.end,
    session.picking,
    session.id,
    session.opening,
    session.variation,
    session.explore,
    summary.accuracy,
    setProgress,
  ]);

  const openingName = (o: TrainOpening) => t(`Train.Opening.${o.id}`, { defaultValue: o.name });
  const variationName = (o: TrainOpening, v: { id: string; name: string }) =>
    t(`Train.Variation.${o.id}.${v.id}`, { defaultValue: v.name });

  /** Opens the session's game in a new analysis tab. */
  function reviewInAnalysis() {
    const sans = mainLine.slice(1).map((n) => n.node.san ?? "");
    const movetext = sans.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(" ");
    createTab({
      tab: {
        name: variation
          ? `${openingName(opening)} · ${variationName(opening, variation)}`
          : openingName(opening),
        type: "analysis",
      },
      setTabs,
      setActiveTab,
      pgn: `${movetext} *`,
    });
  }

  // The grade of the move just played stays up while the user picks the opponent's answer.
  const freshFeedback =
    feedback?.kind === "classifying" || (feedback?.kind === "classified" && feedback.ply === plies);
  const status = (() => {
    if (replacing && !freshFeedback) {
      return {
        color: "var(--cb-info, #82AFCB)",
        icon: <IconArrowsExchange size={18} />,
        title: t("Train.Openings.ReplaceTitle"),
        text: t("Train.Openings.ReplaceDesc"),
      };
    }
    if (forwarding) {
      return {
        color: CLASSIFICATION_COLORS.book,
        icon: <IconPlayerTrackNext size={18} />,
        title: t("Train.Openings.Forwarding"),
        text: t("Train.Openings.ForwardingDesc"),
      };
    }
    if (feedback?.kind === "theory-wrong") {
      return {
        color: "var(--cb-error)",
        icon: <ClassificationIcon classification="mistake" size={20} title={false} />,
        title: t("Train.Openings.NotTheory"),
        text: t("Train.Openings.NotTheoryDesc", {
          san: feedback.san,
          expected: feedback.expectedSan,
        }),
      };
    }
    if (feedback?.kind === "classifying") {
      return {
        color: "var(--cb-text-secondary)",
        icon: <Loader size={14} color="var(--cb-text-secondary)" />,
        title: t("Train.Openings.Checking"),
        text: "",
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
    if (feedback?.kind === "classified") {
      const c = feedback.classification;
      const bad = isBadMove(c);
      const next = replacing ? t("Train.Openings.ReplaceNext") : "";
      return {
        color: CLASSIFICATION_COLORS[c],
        icon: <ClassificationIcon classification={c} size={20} title={false} />,
        title: t(`Train.Openings.Feedback.${c}`, { san: feedback.san }),
        text: (bad && feedback.bestSan
          ? t("Train.Openings.BestWas", { san: feedback.bestSan })
          : c === "best" || c === "great" || c === "brilliant"
            ? ""
            : feedback.bestSan && feedback.bestSan !== feedback.san
              ? t("Train.Openings.BestWas", { san: feedback.bestSan })
              : ""
        )
          .concat(next ? ` ${next}` : "")
          .trim(),
      };
    }
    if (feedback?.kind === "book") {
      return {
        color: CLASSIFICATION_COLORS.book,
        icon: <ClassificationIcon classification="book" size={20} title={false} />,
        title: t("Train.Openings.BookMove", { san: feedback.san }),
        text: inTheory ? t("Train.Openings.KeepGoing") : t("Train.Openings.TheoryDone"),
      };
    }
    return {
      color: "var(--cb-caramel)",
      icon: <IconTarget size={18} />,
      title: t("Train.YourMove"),
      text: inTheory
        ? t("Train.Openings.PlayTheory")
        : explore !== null
          ? t("Train.Openings.ExploreDesc")
          : t("Train.Openings.PlayFree"),
    };
  })();

  /** The theory in full moves, for the progress bar. */
  const theoryTotal = Math.ceil(theory.length / 2);
  const moveNumber = Math.floor(plies / 2) + 1;

  /**
   * Evaluation of the position on the board. Until the book or the engine has it, the last
   * known one before it stays, so the bar does not empty after each move.
   */
  const value = (() => {
    if (!playing) return undefined;
    for (let i = mainLine.findIndex((n) => n.node === currentNode); i >= 0; i--) {
      const known = peekLines(mainLine[i].node.fen)?.[0]?.score.value;
      if (known) return known;
    }
    return undefined;
  })();
  const score = value ? { value, wdl: null } : null;

  const counts = CLASSIFICATIONS.filter((c) => (summary.counts[c] ?? 0) > 0);

  return (
    <>
      <Portal target="#left" style={{ height: "100%" }}>
        <Box className={layout.stage}>
          <div className={layout.frame}>
            <div className={own.bar}>
              {playing ? (
                <>
                  <Text fw={600}>{engine?.name ?? "Stockfish"}</Text>
                  <Text size="sm" c="dimmed">
                    {t(`Train.Openings.Level.${selection.level}`)}
                  </Text>
                </>
              ) : (
                <>
                  <Text fw={600}>{openingName(opening)}</Text>
                  <Text size="sm" c="dimmed" truncate>
                    {formatLine(previewLine)}
                  </Text>
                </>
              )}
            </div>
            <div className={layout.row}>
              <div className={own.eval} onClick={() => !evalOpen && setEvalOpen(true)}>
                {playing && evalOpen && <EvalBar score={score} orientation={orientation} />}
              </div>
              <Box
                ref={boardBoxRef}
                className={classes.chessboard}
                data-board-frame=""
                data-explore={explore !== null || undefined}
                onClick={clearShapes}
              >
                <Chessground
                  ref={cgRef}
                  onPremove={playUserMove}
                  animation={{ enabled: true }}
                  coordinates={showCoordinates !== "no"}
                  coordinatesOnSquares={showCoordinates === "all"}
                  orientation={orientation}
                  drawable={{
                    enabled: true,
                    visible: true,
                    defaultSnapToValidMove: snapArrows,
                    autoShapes: shapes,
                    // As on the analysis board: the node keeps the shapes, chessground's own list stays empty.
                    shapes: [],
                    brushes: DRAWING_BRUSHES as unknown as DrawBrushes,
                    onChange: (drawn) => setShapes(drawn),
                  }}
                  movable={{
                    free: false,
                    color: canMove ? (replacing ? opponentColor : userColor) : undefined,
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
                    !moveHighlight
                      ? undefined
                      : shown
                        ? [shown.from, shown.to]
                        : currentNode.move
                          ? chessgroundMove(currentNode.move)
                          : undefined
                  }
                  turnColor={pos?.turn ?? "white"}
                  fen={boardFen}
                  check={pos?.isCheck() ? pos.turn : false}
                />
                <BoardBadge
                  classification={badge}
                  analysing={grading}
                  square={badgeSquare}
                  orientation={orientation}
                  containerRef={boardBoxRef}
                />
              </Box>
            </div>
            <div className={own.bar}>
              <Text fw={600}>
                {playing
                  ? t("Review.You")
                  : t(
                      userColor === "white" ? "Train.Openings.YouWhite" : "Train.Openings.YouBlack",
                    )}
              </Text>
              {playing && (
                <Text size="sm" c="dimmed">
                  {t(userColor === "white" ? "Fen.White" : "Fen.Black")}
                </Text>
              )}
            </div>
            <div className={layout.tools}>
              <div className={controls.row}>
                {playing ? (
                  <>
                    <ControlButton
                      icon={<IconArrowBackUp size={17} />}
                      label={t("Train.TakeBack")}
                      disabled={!!session.end || awaitingChoice || lastUserPly === null}
                      onClick={takeBack}
                    />
                    <ControlButton
                      icon={<IconRefresh size={17} />}
                      label={t("Train.Restart")}
                      onClick={() => start(opening.id, session.choice)}
                    />
                    <ControlButton
                      icon={<IconArrowsExchange size={17} />}
                      label={t("Train.Openings.Replace")}
                      disabled={explore !== null || replaceablePly === null}
                      onClick={replaceOpponentMove}
                    />
                  </>
                ) : (
                  <ControlButton
                    icon={<IconPlayerPlay size={17} />}
                    label={t("Train.Openings.Replay")}
                    onClick={() => setReplayPly(0)}
                  />
                )}
                <ControlButton
                  icon={<IconSwitchVertical size={17} />}
                  label={t("Board.Controls.Flip")}
                  onClick={() => setFlipped((f) => !f)}
                />
              </div>
            </div>
          </div>
        </Box>
      </Portal>
      <Portal target="#topRight" style={{ height: "100%" }}>
        <BoardPanel>
          {!playing && <TrainModeSwitch id={id} />}
          {!engine && (
            <Alert color="yellow" title={t("Train.NoEngine.Title")} style={{ flexShrink: 0 }}>
              <Text size="sm">
                {t("Train.Openings.NoEngineDesc")}{" "}
                <Link to="/engines">{t("Train.NoEngine.Link")}</Link>
              </Text>
            </Alert>
          )}
          {!playing ? (
            <OpeningPicker
              opening={opening}
              choice={choice}
              level={selection.level}
              progress={progress}
              disabled={!engine}
              onOpening={(openingId) => {
                setReplayPly(null);
                setFlipped(false);
                setSelection((s) => ({ ...s, opening: openingId }));
              }}
              onChoice={(picked) => {
                setReplayPly(null);
                setSelection((s) => ({
                  ...s,
                  variations: { ...s.variations, [opening.id]: picked },
                }));
              }}
              onLevel={(level) => setSelection((s) => ({ ...s, level }))}
              onStart={() => start(opening.id, choice)}
            />
          ) : (
            <>
              <PanelContent>
                <div className={own.header}>
                  <ActionIcon
                    variant="default"
                    size={40}
                    radius="sm"
                    aria-label={t("Train.Openings.Back")}
                    onClick={choose}
                  >
                    <IconChevronLeft size={18} />
                  </ActionIcon>
                  <div style={{ minWidth: 0 }}>
                    <h2 className={own.title}>
                      {variation ? variationName(opening, variation) : openingName(opening)}
                    </h2>
                    <Text size="sm" c="dimmed">
                      {variation ? openingName(opening) : t("Train.Openings.MainLine")}
                    </Text>
                  </div>
                </div>
                {!session.end && (
                  <div>
                    <Group justify="space-between">
                      <Text size="sm" fw={600}>
                        {t(
                          explore !== null
                            ? "Train.Openings.ExploreTag"
                            : inTheory
                              ? "Train.Openings.Theory"
                              : "Train.Openings.FreePlay",
                        )}
                      </Text>
                      <Text size="sm" c="dimmed">
                        {inTheory
                          ? t("Train.Openings.MoveOf", { n: moveNumber, total: theoryTotal })
                          : t("Train.Openings.FreePhase", { n: moveNumber })}
                      </Text>
                    </Group>
                    {explore === null && (
                      <div className={own.progress}>
                        {Array.from({ length: theoryTotal }, (_, i) => (
                          <span
                            key={i}
                            className={own.step}
                            data-state={
                              !inTheory || i < moveNumber - 1
                                ? "done"
                                : i === moveNumber - 1
                                  ? "current"
                                  : undefined
                            }
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <PanelScroll>
                  {session.end ? (
                    <div
                      className={styles.status}
                      style={{ "--status-color": "var(--cb-success)" } as CSSProperties}
                    >
                      <div className={styles.statusTitle}>
                        <IconTrophy size={18} />
                        {t("Train.Openings.Summary.Title")}
                      </div>
                      <Text size="sm" c="dimmed" mt={4}>
                        {t(`Train.Openings.Summary.End.${session.end}`)}
                      </Text>
                      <div className={styles.summaryStats}>
                        <div>
                          <div className={styles.summaryValue}>
                            {summary.accuracy === null ? "–" : summary.accuracy.toFixed(1)}
                          </div>
                          <div className={styles.drillMeta}>
                            {t("Train.Openings.Summary.Accuracy")}
                          </div>
                        </div>
                        <div>
                          <div className={styles.summaryValue}>{session.hints}</div>
                          <div className={styles.drillMeta}>
                            {t("Train.Openings.Summary.Hints")}
                          </div>
                        </div>
                        <div>
                          <div className={styles.summaryValue}>{session.theoryMisses}</div>
                          <div className={styles.drillMeta}>
                            {t("Train.Openings.Summary.TheoryMisses")}
                          </div>
                        </div>
                        <div>
                          <div className={styles.summaryValue}>{formatEval(lastEval) || "–"}</div>
                          <div className={styles.drillMeta}>{t("Train.Openings.Summary.Eval")}</div>
                        </div>
                      </div>
                      <div className={styles.summaryCounts}>
                        {counts.map((c) => (
                          <div key={c} className={styles.summaryCount}>
                            <ClassificationIcon classification={c} size={18} />
                            <span>{t(`Classification.${c}`)}</span>
                            <span style={{ color: CLASSIFICATION_COLORS[c], fontWeight: 700 }}>
                              {summary.counts[c]}
                            </span>
                          </div>
                        ))}
                      </div>
                      <Group gap="xs" grow mt="md">
                        <Button
                          radius="xl"
                          leftSection={<IconRefresh size={16} />}
                          onClick={() => start(opening.id, session.choice)}
                        >
                          {t("Train.Openings.Summary.Again")}
                        </Button>
                        <Button
                          variant="default"
                          radius="xl"
                          leftSection={<IconList size={16} />}
                          onClick={choose}
                        >
                          {t("Train.Openings.Summary.Other")}
                        </Button>
                      </Group>
                      <Button
                        mt="xs"
                        fullWidth
                        variant="subtle"
                        radius="xl"
                        leftSection={<IconMicroscope size={16} />}
                        onClick={reviewInAnalysis}
                      >
                        {t("Train.Openings.Summary.Review")}
                      </Button>
                    </div>
                  ) : (
                    <div
                      className={styles.status}
                      style={{ "--status-color": status.color } as CSSProperties}
                    >
                      <div className={styles.statusTitle}>
                        {status.icon}
                        {status.title}
                      </div>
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
                  )}
                </PanelScroll>
                {!session.end && awaitingChoice && (
                  <Group gap="xs" grow>
                    <Button leftSection={<IconArrowBackUp size={16} />} onClick={tryAgain}>
                      {t("Train.Openings.TryAgain")}
                    </Button>
                    <Button
                      variant="default"
                      rightSection={<IconArrowRight size={16} />}
                      onClick={acknowledge}
                    >
                      {t("Train.Openings.Continue")}
                    </Button>
                  </Group>
                )}
                {!session.end && !awaitingChoice && (
                  <Group gap="xs" grow>
                    <Button
                      variant="default"
                      leftSection={<IconBulb size={17} />}
                      onClick={showHint}
                      disabled={!userTurn || !atEnd || paused}
                    >
                      {hint && hint.fen === endFen
                        ? t("Train.Openings.HintShown", { san: hint.san })
                        : t("Train.Openings.ShowHint")}
                    </Button>
                    {explore !== null && (
                      <Button
                        variant="default"
                        leftSection={<IconBook size={16} />}
                        onClick={backToTraining}
                      >
                        {t("Train.Openings.BackToTraining")}
                      </Button>
                    )}
                  </Group>
                )}
              </PanelContent>
              <PanelMoves>
                <GameNotation analysisBoard />
                {inTheory && !session.end && (
                  <Text size="sm" c="dimmed">
                    {t("Train.Openings.TheoryNote", { n: theoryTotal })}
                  </Text>
                )}
                <MoveControls readOnly />
              </PanelMoves>
            </>
          )}
        </BoardPanel>
      </Portal>
    </>
  );
}

export default OpeningTrain;
