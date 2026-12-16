import type { DrawBrushes, DrawShape } from "@lichess-org/chessground/draw";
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
  SegmentedControl,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import {
  IconArrowBackUp,
  IconArrowLeft,
  IconArrowsShuffle,
  IconArrowRight,
  IconArrowsExchange,
  IconBook,
  IconBulb,
  IconChessKnight,
  IconFlask,
  IconList,
  IconMicroscope,
  IconPlayerTrackNext,
  IconRefresh,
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
import {
  CLASSIFICATION_COLORS,
  badgeOnTop,
  classificationBoardSvg,
} from "@/components/icons/classification/glyphs";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import {
  activeTabAtom,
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
import { positionFromFen } from "@/utils/chessops";
import type { LocalEngine } from "@/utils/engines";
import {
  bookKey,
  bookLines,
  type EngineLine,
  isBadMove,
  OPENING_LEVELS,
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
import { getTrainOutcome, pickTrainEngine } from "@/utils/train";
import {
  findTrainOpening,
  findTrainVariation,
  BASE_VARIATION,
  pickTrainVariation,
  RANDOM_VARIATION,
  TRAIN_OPENINGS,
  type TrainOpening,
} from "@/utils/trainOpenings";
import { treeIteratorMainLine } from "@/utils/treeReducer";
import GameNotation from "../common/GameNotation";
import MoveControls from "../common/MoveControls";
import PieceComponent from "../common/Piece";
import { TreeStateContext } from "../common/TreeStateContext";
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

/** Finished sessions and best accuracy per opening and per "opening/variation". */
type OpeningProgress = Record<string, { sessions: number; best: number | null }>;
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

/** The theory line as move-pair chips; the user's own moves stand out. */
function LineChips({ line, side }: { line: string[]; side: Color }) {
  const pairs: string[][] = [];
  line.forEach((san, i) => {
    if (i % 2 === 0) pairs.push([san]);
    else pairs[pairs.length - 1].push(san);
  });
  const userIndex = side === "white" ? 0 : 1;
  return (
    <div className={styles.lineChips}>
      {pairs.map((pair, n) => (
        <span key={n} className={styles.lineChip}>
          <span className={styles.lineNo}>{n + 1}.</span>
          {pair.map((san, j) => (
            <span key={j} className={j === userIndex ? styles.lineOwn : undefined}>
              {san}
            </span>
          ))}
        </span>
      ))}
    </div>
  );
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
  const setTabs = useSetAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);
  const recordedSession = useRef<number | null>(null);

  const opening =
    findTrainOpening(session.picking ? selection.opening : session.opening) ?? TRAIN_OPENINGS[0];
  const variation = session.picking ? undefined : findTrainVariation(opening, session.variation);
  const line = variation?.line ?? opening.line;
  const theory = useMemo(() => theoryMoves({ line }), [line]);
  // Picking: the opening whose variations are listed, or null for the opening list.
  const [browsing, setBrowsing] = useState<string | null>(null);
  const browsed = findTrainOpening(browsing);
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
  const [pos] = positionFromFen(currentNode.fen);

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
    setBrowsing(null);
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

  // A move queued while the opponent was thinking is played when it answers.
  useEffect(() => {
    if (endTurn === userColor && plies > 0) cgRef.current?.playPremove();
  }, [endFen, endTurn, userColor, plies]);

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

  const orientation = userColor;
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
  const shapes: DrawShape[] = stylizeShapes(currentNode.shapes, orientation);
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
  if (currentMark && currentNode.move && "to" in currentNode.move) {
    const html = classificationBoardSvg(currentMark);
    if (html) {
      shapes.push({
        orig: makeSquare(currentNode.move.to) as Key,
        customSvg: { html: badgeOnTop(html, shapes), center: "orig" },
      });
    }
  }
  if (
    !markOf(currentNode) &&
    currentNode.move &&
    feedback?.kind === "theory-wrong" &&
    !feedback.undone &&
    "to" in currentNode.move
  ) {
    const html = classificationBoardSvg("mistake");
    if (html) {
      shapes.push({
        orig: makeSquare(currentNode.move.to) as Key,
        customSvg: { html: badgeOnTop(html, shapes), center: "orig" },
      });
    }
  }

  const userTurn = endTurn === userColor;
  /** Test mode, the opponent's turn: the user picks its move. */
  const replacing = playing && explore !== null && endTurn === opponentColor;
  const dests = pos && (userTurn || replacing) ? chessgroundDests(pos) : new Map();
  const canMove =
    playing && !!engine && atEnd && !session.end && !outcome && !paused && (userTurn || replacing);

  const { ref: parentRef, height: parentHeight } = useElementSize();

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

  const phaseLabel =
    explore !== null
      ? t("Train.Openings.ExploreTag")
      : inTheory
        ? t("Train.Openings.TheoryPhase", {
            n: Math.min(theory.length, plies + 1),
            total: theory.length,
          })
        : t("Train.Openings.FreePhase", { n: Math.floor(plies / 2) + 1 });

  const whiteOpenings = TRAIN_OPENINGS.filter((o) => o.side === "white");
  const blackOpenings = TRAIN_OPENINGS.filter((o) => o.side === "black");

  const openingCard = (o: TrainOpening) => (
    <UnstyledButton
      key={o.id}
      className={styles.drill}
      data-active={selection.opening === o.id || undefined}
      disabled={!engine}
      onClick={() => (o.variations.length > 0 ? setBrowsing(o.id) : start(o.id))}
    >
      <div className={styles.drillPieces}>
        <PieceComponent piece={{ role: "knight", color: o.side }} size={34} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div className={styles.drillTitle}>
          {t(`Train.Opening.${o.id}`, { defaultValue: o.name })}
        </div>
        <LineChips line={o.line} side={o.side} />
        <div className={styles.drillMeta} style={{ marginTop: 6 }}>
          {[
            o.variations.length > 0 &&
              t("Train.Openings.VariationCount", { count: o.variations.length }),
            progressText(o.id),
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
      </div>
    </UnstyledButton>
  );

  function progressText(key: string) {
    const p = progress[key];
    if (!p) return "";
    return p.best === null
      ? t("Train.Openings.Progress.Sessions", { count: p.sessions })
      : t("Train.Openings.Progress.Best", { count: p.sessions, best: Math.round(p.best) });
  }

  const variationCard = (
    o: TrainOpening,
    v: TrainOpening["variations"][number] | typeof BASE_VARIATION | null,
  ) => {
    if (v === BASE_VARIATION) {
      return (
        <UnstyledButton
          key={BASE_VARIATION}
          className={styles.drill}
          data-active={
            (selection.variations?.[o.id] ?? BASE_VARIATION) === BASE_VARIATION || undefined
          }
          disabled={!engine}
          onClick={() => start(o.id, BASE_VARIATION)}
        >
          <div className={styles.drillPieces}>
            <PieceComponent piece={{ role: "knight", color: o.side }} size={34} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className={styles.drillTitle}>{t("Train.Openings.BaseMode")}</div>
            <LineChips line={o.line} side={o.side} />
            <div className={styles.drillMeta} style={{ marginTop: 6 }}>
              {[t("Train.Openings.BaseModeDesc"), progressText(`${o.id}/${BASE_VARIATION}`)]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
        </UnstyledButton>
      );
    }
    const choice = v?.id ?? RANDOM_VARIATION;
    const meta = v ? progressText(`${o.id}/${v.id}`) : "";
    return (
      <UnstyledButton
        key={choice}
        className={styles.drill}
        data-active={(selection.variations?.[o.id] ?? BASE_VARIATION) === choice || undefined}
        disabled={!engine}
        onClick={() => start(o.id, choice)}
      >
        <div className={styles.drillPieces}>
          {v ? (
            <PieceComponent piece={{ role: "knight", color: o.side }} size={34} />
          ) : (
            <div className={styles.randomIcon}>
              <IconArrowsShuffle size={20} />
            </div>
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className={styles.drillTitle}>
            {v ? variationName(o, v) : t("Train.Openings.RandomVariation")}
          </div>
          {v ? (
            <LineChips line={v.line} side={o.side} />
          ) : (
            <div className={styles.drillMeta}>{t("Train.Openings.RandomVariationDesc")}</div>
          )}
          {meta && (
            <div className={styles.drillMeta} style={{ marginTop: 6 }}>
              {meta}
            </div>
          )}
        </div>
      </UnstyledButton>
    );
  };

  const levelControl = (
    <SegmentedControl
      fullWidth
      radius="xl"
      size="xs"
      value={selection.level}
      onChange={(v) => setSelection((s) => ({ ...s, level: v as OpeningLevel }))}
      data={OPENING_LEVELS.map((l) => ({ value: l, label: t(`Train.Openings.Level.${l}`) }))}
    />
  );

  const counts = CLASSIFICATIONS.filter((c) => (summary.counts[c] ?? 0) > 0);

  return (
    <>
      <Portal target="#left" style={{ height: "100%" }}>
        <Box w="100%" h="100%" ref={parentRef}>
          <Box
            className={classes.chessboard}
            style={{ maxWidth: parentHeight }}
            data-explore={explore !== null || undefined}
          >
            <Chessground
              ref={cgRef}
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
              premovable={{ enabled: true }}
              lastMove={
                moveHighlight && currentNode.move ? chessgroundMove(currentNode.move) : undefined
              }
              turnColor={pos?.turn ?? "white"}
              fen={currentNode.fen}
              check={pos?.isCheck() ? pos.turn : false}
            />
          </Box>
        </Box>
      </Portal>
      <Portal target="#topRight" style={{ height: "100%" }}>
        <Paper h="100%" withBorder p="md" style={{ overflow: "hidden" }}>
          <ScrollArea h="100%" offsetScrollbars>
            <Stack gap="md">
              <TrainModeSwitch id={id} />

              {!engine && (
                <Alert color="yellow" title={t("Train.NoEngine.Title")}>
                  <Text size="sm">
                    {t("Train.Openings.NoEngineDesc")}{" "}
                    <Link to="/engines">{t("Train.NoEngine.Link")}</Link>
                  </Text>
                </Alert>
              )}

              {!playing && browsed ? (
                <>
                  <Button
                    variant="subtle"
                    color="gray"
                    radius="xl"
                    size="compact-sm"
                    leftSection={<IconArrowLeft size={16} />}
                    onClick={() => setBrowsing(null)}
                    style={{ alignSelf: "flex-start" }}
                  >
                    {t("Train.Openings.Back")}
                  </Button>
                  <div>
                    <div className={styles.drillTitle}>{openingName(browsed)}</div>
                    <div className={styles.drillMeta}>
                      {t(`Train.Opening.${browsed.id}.Desc`, {
                        defaultValue: browsed.description,
                      })}
                    </div>
                  </div>
                  <Stack gap={6}>
                    <span className={styles.sectionLabel}>{t("Train.Openings.Level")}</span>
                    {levelControl}
                  </Stack>
                  <Stack gap={6}>
                    <span className={styles.sectionLabel}>{t("Train.Openings.BaseSection")}</span>
                    <div className={styles.openings}>{variationCard(browsed, BASE_VARIATION)}</div>
                  </Stack>
                  <Stack gap={6}>
                    <span className={styles.sectionLabel}>{t("Train.Openings.Variations")}</span>
                    <div className={styles.openings}>
                      {variationCard(browsed, null)}
                      {browsed.variations.map((v) => variationCard(browsed, v))}
                    </div>
                  </Stack>
                </>
              ) : !playing ? (
                <>
                  <Stack gap={6}>
                    <span className={styles.sectionLabel}>{t("Train.Openings.AsWhite")}</span>
                    <div className={styles.openings}>{whiteOpenings.map(openingCard)}</div>
                  </Stack>
                  <Stack gap={6}>
                    <span className={styles.sectionLabel}>{t("Train.Openings.AsBlack")}</span>
                    <div className={styles.openings}>{blackOpenings.map(openingCard)}</div>
                  </Stack>
                  <Text size="sm" c="dimmed">
                    {t("Train.Openings.HowItWorks")}
                  </Text>
                </>
              ) : (
                <>
                  <Button
                    variant="subtle"
                    color="gray"
                    radius="xl"
                    size="compact-sm"
                    leftSection={<IconArrowLeft size={16} />}
                    onClick={choose}
                    style={{ alignSelf: "flex-start" }}
                  >
                    {t("Train.Openings.Back")}
                  </Button>
                  <div className={styles.drill} data-active>
                    <div className={styles.drillPieces}>
                      <PieceComponent piece={{ role: "knight", color: opening.side }} size={34} />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className={styles.drillTitle}>{openingName(opening)}</div>
                      {variation && (
                        <div className={styles.variationName}>
                          {variationName(opening, variation)}
                        </div>
                      )}
                      <div className={styles.drillMeta}>
                        {variation
                          ? t(`Train.Variation.${opening.id}.${variation.id}.Desc`, {
                              defaultValue: variation.description,
                            })
                          : t(`Train.Opening.${opening.id}.Desc`, {
                              defaultValue: opening.description,
                            })}
                      </div>
                    </div>
                  </div>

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
                      <Group justify="space-between" wrap="nowrap" gap="xs">
                        <div className={styles.statusTitle}>
                          {status.icon}
                          {status.title}
                        </div>
                        <Group gap={6} wrap="nowrap">
                          {explore !== null ? (
                            <IconFlask size={14} color="var(--cb-text-secondary)" />
                          ) : inTheory ? (
                            <IconBook size={14} color="var(--cb-text-secondary)" />
                          ) : (
                            <IconChessKnight size={14} color="var(--cb-text-secondary)" />
                          )}
                          <Text size="xs" c="dimmed" fw={600} style={{ whiteSpace: "nowrap" }}>
                            {phaseLabel}
                          </Text>
                        </Group>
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
                  )}

                  {!session.end && awaitingChoice && (
                    <Group gap="xs" grow>
                      <Button
                        radius="xl"
                        leftSection={<IconArrowBackUp size={16} />}
                        onClick={tryAgain}
                      >
                        {t("Train.Openings.TryAgain")}
                      </Button>
                      <Button
                        variant="default"
                        radius="xl"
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
                        radius="xl"
                        leftSection={<IconArrowBackUp size={16} />}
                        onClick={takeBack}
                        disabled={lastUserPly === null}
                      >
                        {t("Train.TakeBack")}
                      </Button>
                      <Button
                        variant="default"
                        radius="xl"
                        leftSection={<IconBulb size={16} />}
                        onClick={showHint}
                        disabled={!userTurn || !atEnd || paused}
                      >
                        {t("Train.Openings.Hint")}
                        {session.hints > 0 ? ` (${session.hints})` : ""}
                      </Button>
                      <Button
                        variant="default"
                        radius="xl"
                        leftSection={<IconRefresh size={16} />}
                        onClick={() => start(opening.id, session.choice)}
                      >
                        {t("Train.Restart")}
                      </Button>
                    </Group>
                  )}

                  {!session.end && !awaitingChoice && (
                    <Group gap="xs" grow>
                      {explore === null ? (
                        <Button
                          variant="light"
                          radius="xl"
                          leftSection={<IconArrowsExchange size={16} />}
                          onClick={replaceOpponentMove}
                          disabled={replaceablePly === null}
                        >
                          {t("Train.Openings.Replace")}
                        </Button>
                      ) : (
                        <Button
                          variant="default"
                          radius="xl"
                          leftSection={<IconBook size={16} />}
                          onClick={backToTraining}
                        >
                          {t("Train.Openings.BackToTraining")}
                        </Button>
                      )}
                    </Group>
                  )}

                  <div className={styles.help}>
                    <Group justify="space-between" wrap="nowrap" gap="xs">
                      <Text size="sm" fw={600} truncate>
                        {t("Train.Openings.Level")}: {t(`Train.Openings.Level.${selection.level}`)}
                      </Text>
                      <Group gap={6} wrap="nowrap">
                        {hint && hint.fen === endFen && (
                          <Text size="xs" fw={600} c="dimmed" style={{ whiteSpace: "nowrap" }}>
                            {t("Train.Openings.HintShown", { san: hint.san })}
                          </Text>
                        )}
                        {lastEval !== undefined && (
                          <span className={styles.evalPill}>{formatEval(lastEval)}</span>
                        )}
                      </Group>
                    </Group>
                  </div>
                </>
              )}
            </Stack>
          </ScrollArea>
        </Paper>
      </Portal>
      <Portal target="#bottomRight" style={{ height: "100%" }}>
        <Stack h="100%" gap="xs">
          <Stack flex={1} gap="xs" mih={0}>
            <GameNotation />
            <MoveControls readOnly />
          </Stack>
        </Stack>
      </Portal>
    </>
  );
}

export default OpeningTrain;
