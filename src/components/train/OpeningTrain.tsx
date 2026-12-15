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
  SegmentedControl,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import {
  IconArrowBackUp,
  IconArrowLeft,
  IconArrowRight,
  IconBook,
  IconBulb,
  IconChessKnight,
  IconList,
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
import { atom, useAtom, useAtomValue } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { type CSSProperties, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { commands, type ScoreValue } from "@/bindings";
import { ENGINE_ARROW_COLORS, ENGINE_ARROW_OPACITY, styledArrow } from "@/chessground/arrows";
import { Chessground, type ChessgroundRef } from "@/chessground/Chessground";
import {
  CLASSIFICATION_COLORS,
  classificationBoardSvg,
} from "@/components/icons/classification/glyphs";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { enginesAtom, moveHighlightAtom, showCoordinatesAtom, showDestsAtom } from "@/state/atoms";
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
import { findTrainOpening, TRAIN_OPENINGS, type TrainOpening } from "@/utils/trainOpenings";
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
/** The opponent's theory moves come almost at once (a short beat to see them). */
const THEORY_DELAY_MS = 350;
/** How long a wrong theory move stays on the board before it is taken back. */
const WRONG_UNDO_MS = 900;

const BOOKS = import.meta.glob<OpeningBook>("../../data/openingBook/*.json", {
  import: "default",
});

type OpeningSelection = { opening: string; level: OpeningLevel };

const selectionFamily = atomFamily((tab: string) =>
  atomWithStorage<OpeningSelection>(`train-opening-${tab}`, {
    opening: TRAIN_OPENINGS[0].id,
    level: "intermediate",
  }),
);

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
};

const sessionFamily = atomFamily((_tab: string) =>
  atom<Session>({
    id: 0,
    picking: true,
    opening: "",
    records: {},
    opponentMarks: {},
    evals: {},
    hints: 0,
    hintFens: [],
    theoryMisses: 0,
    feedback: null,
    end: null,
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
function LineChips({ opening }: { opening: TrainOpening }) {
  const pairs: string[][] = [];
  opening.line.forEach((san, i) => {
    if (i % 2 === 0) pairs.push([san]);
    else pairs[pairs.length - 1].push(san);
  });
  const userIndex = opening.side === "white" ? 0 : 1;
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

  const opening =
    findTrainOpening(session.picking ? selection.opening : session.opening) ?? TRAIN_OPENINGS[0];
  const theory = useMemo(() => theoryMoves(opening), [opening]);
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
  const inTheory = plies < theory.length;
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

  function start(openingId: string) {
    cancelAll();
    setSelection((s) => ({ ...s, opening: openingId }));
    setFen(INITIAL_FEN);
    setResult("*");
    setHint(null);
    setEngineError(null);
    setSession((s) => ({
      id: s.id + 1,
      picking: false,
      opening: openingId,
      records: {},
      opponentMarks: {},
      evals: {},
      hints: 0,
      hintFens: [],
      theoryMisses: 0,
      feedback: null,
      end: null,
    }));
  }

  function choose() {
    cancelAll();
    setFen(INITIAL_FEN);
    setResult("*");
    setHint(null);
    setSession((s) => ({ ...s, id: s.id + 1, picking: true, feedback: null, end: null }));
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
      return { ...s, records, evals, opponentMarks, feedback: null, end: null };
    });
  }

  const feedback = session.feedback;
  /** A bad move waits for "Try again" or "Continue" (shown in place of Hint / Restart). */
  const awaitingChoice =
    feedback?.kind === "classified" && isBadMove(feedback.classification) && !feedback.acknowledged;
  const paused =
    feedback?.kind === "classifying" ||
    (feedback?.kind === "theory-wrong" && !feedback.undone) ||
    (feedback?.kind === "classified" &&
      isBadMove(feedback.classification) &&
      !feedback.acknowledged);

  // --- The opponent ------------------------------------------------------------

  useEffect(() => {
    if (!playing || session.end || outcome || endTurn === userColor || paused) return;
    if (root.fen !== INITIAL_FEN) return;
    if (plies < theory.length) {
      const expected = theory[plies];
      const move = parseUci(expected.uci);
      const timer = setTimeout(() => {
        if (!move) return;
        appendMove({ payload: move, opponent: true });
        markOpponent(plies + 1, expected.fenBefore, expected.uci, "book", expected.san);
      }, THEORY_DELAY_MS);
      return () => clearTimeout(timer);
    }
    let cancelled = false;
    const sessionId = session.id;
    setThinking(true);
    setEngineError(null);
    linesFor(endFen, OPPONENT_MS)
      .then((lines) => {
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
          .filter(([k]) => k >= theory.length && k <= plies)
          .sort((a, b) => a[0] - b[0])
          .map(([, v]) => v);
        const over = sessionEnd({ plies, evals, gameOver: false });
        if (over) {
          setSession((s) => ({ ...s, end: over }));
          return;
        }
        const pick = pickOpponentMove(lines, endTurn, selection.level);
        const move = pick ? parseUci(pick.uci) : undefined;
        if (!pick || !move) return;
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
        .filter(([k]) => k >= theory.length && k <= plies)
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v),
    [session.evals, theory.length, plies],
  );
  useEffect(() => {
    if (!playing || session.end || paused) return;
    const over = sessionEnd({ plies, evals: evalList, gameOver: !!outcome });
    if (over) setSession((s) => ({ ...s, end: over }));
  }, [playing, session.end, paused, plies, evalList, outcome, setSession]);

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

    if (plies < theory.length) {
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
    for (let p = plies; p >= 1; p--) {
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

  const shapes: DrawShape[] = [];
  if (atEnd && hint && hint.fen === endFen) {
    const s = arrow(hint.uci, ENGINE_ARROW_COLORS[0]);
    if (s) shapes.push(s);
  }
  if (atEnd && feedback?.kind === "theory-wrong" && feedback.undone && endFen === feedback.fen) {
    const s = arrow(feedback.expectedUci, ENGINE_ARROW_COLORS[0]);
    if (s) shapes.push(s);
  }
  // Icons of the current move and of the one before it (the user's move and
  // the opponent's answer), unless the later move landed on the earlier square.
  const markOf = (n: (typeof mainLine)[number]["node"]) =>
    session.records[n.halfMoves]?.classification ?? session.opponentMarks[n.halfMoves];
  const currentIndex = mainLine.findIndex((n) => n.node === currentNode);
  const iconNodes = [currentIndex, currentIndex - 1]
    .filter((i) => i >= 1)
    .map((i) => mainLine[i].node)
    .filter((n) => markOf(n) && n.move && "to" in n.move);
  const currentTo = currentNode.move && "to" in currentNode.move ? currentNode.move.to : undefined;
  for (const n of iconNodes) {
    const to = n.move && "to" in n.move ? n.move.to : undefined;
    if (to === undefined || (n !== currentNode && to === currentTo)) continue;
    const html = classificationBoardSvg(markOf(n)!);
    if (html) shapes.push({ orig: makeSquare(to) as Key, customSvg: { html, center: "orig" } });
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
        customSvg: { html, center: "orig" },
      });
    }
  }

  const userTurn = endTurn === userColor;
  const dests = pos && userTurn ? chessgroundDests(pos) : new Map();
  const canMove = playing && !!engine && atEnd && !session.end && !outcome && !paused;

  const { ref: parentRef, height: parentHeight } = useElementSize();

  // --- Panel ----------------------------------------------------------------------

  const lastEval = evalList.length > 0 ? evalList[evalList.length - 1] : undefined;
  const summary = useMemo(() => summarize(Object.values(session.records)), [session.records]);

  const status = (() => {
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
      return {
        color: CLASSIFICATION_COLORS[c],
        icon: <ClassificationIcon classification={c} size={20} title={false} />,
        title: t(`Train.Openings.Feedback.${c}`, { san: feedback.san }),
        text:
          bad && feedback.bestSan
            ? t("Train.Openings.BestWas", { san: feedback.bestSan })
            : c === "best" || c === "great" || c === "brilliant"
              ? ""
              : feedback.bestSan && feedback.bestSan !== feedback.san
                ? t("Train.Openings.BestWas", { san: feedback.bestSan })
                : "",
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
      text: inTheory ? t("Train.Openings.PlayTheory") : t("Train.Openings.PlayFree"),
    };
  })();

  const phaseLabel = inTheory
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
      onClick={() => start(o.id)}
    >
      <div className={styles.drillPieces}>
        <PieceComponent piece={{ role: "knight", color: o.side }} size={34} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div className={styles.drillTitle}>
          {t(`Train.Opening.${o.id}`, { defaultValue: o.name })}
        </div>
        <LineChips opening={o} />
      </div>
    </UnstyledButton>
  );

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
          <Box className={classes.chessboard} style={{ maxWidth: parentHeight }}>
            <Chessground
              ref={cgRef}
              animation={{ enabled: true }}
              coordinates={showCoordinates !== "no"}
              coordinatesOnSquares={showCoordinates === "all"}
              orientation={orientation}
              drawable={{ enabled: true, visible: true, autoShapes: shapes }}
              movable={{
                free: false,
                color: canMove ? userColor : undefined,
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

              {!playing ? (
                <>
                  <Stack gap={6}>
                    <span className={styles.sectionLabel}>{t("Train.Openings.Level")}</span>
                    {levelControl}
                  </Stack>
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
                      <div className={styles.drillTitle}>
                        {t(`Train.Opening.${opening.id}`, { defaultValue: opening.name })}
                      </div>
                      <div className={styles.drillMeta}>
                        {t(`Train.Opening.${opening.id}.Desc`, {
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
                          onClick={() => start(opening.id)}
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
                          {inTheory ? (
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
                        onClick={() => start(opening.id)}
                      >
                        {t("Train.Restart")}
                      </Button>
                    </Group>
                  )}

                  <div className={styles.help}>
                    <Group justify="space-between" wrap="nowrap" gap="xs">
                      <Text size="sm" fw={600} truncate>
                        {hint && hint.fen === endFen
                          ? t("Train.Openings.HintShown", { san: hint.san })
                          : `${t("Train.Openings.Level")}: ${t(`Train.Openings.Level.${selection.level}`)}`}
                      </Text>
                      {lastEval !== undefined && (
                        <span className={styles.evalPill}>{formatEval(lastEval)}</span>
                      )}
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
