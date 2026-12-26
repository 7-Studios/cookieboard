import type { Key } from "@lichess-org/chessground/types";
import { Button, CloseButton, Modal } from "@mantine/core";
import {
  IconArrowRight,
  IconBulb,
  IconCheck,
  IconClock,
  IconExternalLink,
  IconRefresh,
  IconX,
} from "@tabler/icons-react";
import { makeSquare, parseSquare, parseUci, type NormalMove } from "chessops";
import { normalizeMove } from "chessops/chess";
import { chessgroundDests, chessgroundMove } from "chessops/compat";
import { makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import { useAtom, useAtomValue } from "jotai";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Chessground } from "@/chessground/Chessground";
import { BoardBadge } from "@/components/boards/BoardBadge";
import { formatClock } from "@/components/boards/Clock";
import PieceComponent from "@/components/common/Piece";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { moveHighlightAtom, showCoordinatesAtom, showDestsAtom } from "@/state/atoms";
import boardClasses from "@/styles/Chessboard.module.css";
import {
  errorKey,
  PRACTICE_SIZE,
  practiceProgress,
  solvedErrorsAtom,
} from "@/utils/accounts/practice";
import type { Example } from "@/utils/accounts/weaknesses";
import { positionFromFen } from "@/utils/chessops";
import { CLASSIFICATIONS, type Classification } from "@/utils/classification/types";
import { formatDayMonthYear } from "@/utils/format";
import { playMoveSound } from "@/utils/sound";
import styles from "./StatsPractice.module.css";

/** Whether `move` from `fen` is the engine's best move (compared as SAN, so castling notations agree). */
export function isBest(fen: string, move: NormalMove, best: string | null) {
  const [pos] = positionFromFen(fen);
  const target = best ? parseUci(best) : undefined;
  if (!pos || !target) return false;
  const played = normalizeMove(pos, move);
  if (!pos.isLegal(played)) return false;
  return makeSan(pos.clone(), played) === makeSan(pos.clone(), normalizeMove(pos, target));
}

/** The position after `move`, with the move's name and squares for the board to mark. */
export function afterMove(fen: string, move: NormalMove) {
  const [pos] = positionFromFen(fen);
  if (!pos) return null;
  const played = normalizeMove(pos, move) as NormalMove;
  if (!pos.isLegal(played)) return null;
  // Castling is a king-to-rook move in chessops; the badge belongs where the king lands.
  const san = makeSan(pos.clone(), played);
  const rank = played.to & ~7;
  const to = san.startsWith("O-O-O") ? rank + 2 : san.startsWith("O-O") ? rank + 6 : played.to;
  const from = played.from;
  pos.play(played);
  return { fen: makeFen(pos.toSetup()), turn: pos.turn, check: pos.isCheck(), san, from, to };
}

/** The position after the engine's best move, with that move for the board to mark. */
export function afterBest(fen: string, best: string | null) {
  const move = best ? parseUci(best) : undefined;
  return move && "from" in move ? afterMove(fen, move) : null;
}

/** The player's clock at the error, in seconds: clocks[k] is read after their move k + 1. */
export function clockAt({ game, ply }: Pick<Example, "game" | "ply">) {
  return game.clocks[Math.ceil(ply / 2) - 1] ?? null;
}

/** How long a wrong move stays on the board before the piece goes back. */
const WRONG_MOVE_MS = 700;

type Mark = "solved" | "shown";
interface Run {
  items: Example[];
  /** Every error known when the run started, to notice the ones analysed since. */
  known: Set<string>;
}

/** The next errors to train, or the last ones solved when none is left (or on request). */
function startRun(pool: Example[], solved: Record<string, number>, review = false): Run {
  const { pending, done } = practiceProgress(pool, solved);
  return {
    items: (review || !pending.length ? done : pending).slice(0, PRACTICE_SIZE),
    known: new Set([...pending, ...done].map(errorKey)),
  };
}

/**
 * Replays the player's own errors: find the move the engine preferred. Solved errors are
 * remembered and leave the next runs. `pool` may grow while games are analysed; the run on
 * screen stays as it is and the new errors join the next one.
 */
export function StatsPractice({
  pool,
  onClose,
  onOpen,
}: {
  pool: Example[];
  onClose: () => void;
  onOpen: (e: Example) => void;
}) {
  const { t } = useTranslation();
  const [solved, setSolved] = useAtom(solvedErrorsAtom);
  const [run, setRun] = useState(() => startRun(pool, solved));
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  // One past the last position shows the summary.
  const [index, setIndex] = useState(0);
  const { items } = run;
  const item = items[index] as Example | undefined;
  const { pending, done, total } = practiceProgress(pool, solved);
  const count = items.filter((e) => marks[errorKey(e)] === "solved").length;
  const fresh = pending.filter((e) => !run.known.has(errorKey(e))).length;

  const start = (review = false) => {
    setRun(startRun(pool, solved, review));
    setMarks({});
    setIndex(0);
  };
  const next = () => {
    // The first position left after this one, then any skipped before it.
    const order = items.map((_, i) => (index + 1 + i) % items.length);
    setIndex(order.find((i) => !marks[errorKey(items[i])]) ?? items.length);
  };
  const mark = (e: Example, value: Mark) => {
    const key = errorKey(e);
    // Trying a solved position again, or seeing its answer, leaves it solved.
    setMarks((m) => (m[key] === "solved" ? m : { ...m, [key]: value }));
    if (value === "solved") setSolved((s) => ({ ...s, [key]: s[key] ?? Date.now() }));
  };

  if (!items.length) return null;
  const list = (
    <div className={styles.list}>
      <div className={styles.between}>
        <b>{t("Weak.Practice.ThisList")}</b>
        <span>{t("Weak.Practice.ListDone", { n: count, total: items.length })}</span>
      </div>
      <div className={styles.positions}>
        {items.map((e, i) => {
          const value = marks[errorKey(e)];
          const label = {
            solved: t("Weak.Practice.State.Solved"),
            shown: t("Weak.Practice.State.Shown"),
            none: t("Weak.Practice.State.Pending"),
          }[value ?? "none"];
          return (
            <button
              key={errorKey(e)}
              type="button"
              data-mark={value}
              aria-current={i === index || undefined}
              aria-label={t("Weak.Practice.Position", { n: i + 1, state: label })}
              title={label}
              onClick={() => setIndex(i)}
            >
              {value === "solved" ? (
                <IconCheck size={16} stroke={2.6} />
              ) : value === "shown" ? (
                <IconBulb size={16} />
              ) : (
                i + 1
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
  return (
    <Modal
      opened
      onClose={onClose}
      size="auto"
      radius="lg"
      padding="lg"
      withCloseButton={false}
      aria-label={t("Weak.Practice.Heading")}
    >
      <div className={styles.header}>
        <h2>{t("Weak.Practice.Heading")}</h2>
        <span>{t("Weak.Practice.TotalDone", { n: done.length, total })}</span>
        <CloseButton size="lg" radius="xl" aria-label={t("Common.Close")} onClick={onClose} />
      </div>
      {item ? (
        <Position
          key={errorKey(item)}
          item={item}
          mark={marks[errorKey(item)]}
          onMark={(value) => mark(item, value)}
          onNext={next}
          onOpen={() => onOpen(item)}
          list={list}
        />
      ) : (
        <div className={styles.summary}>
          {list}
          <div className={styles.status}>
            <div className={styles.result}>
              <strong>{t("Weak.Practice.Summary", { n: count, total: items.length })}</strong>
              {count < items.length && <span>{t("Weak.Practice.ShownReturn")}</span>}
              <div className={styles.track}>
                <div style={{ width: `${total ? (done.length / total) * 100 : 0}%` }} />
              </div>
              <div className={styles.between}>
                <span>{t("Weak.Practice.TotalDone", { n: done.length, total })}</span>
                <span>{t("Weak.Practice.Left", { n: pending.length })}</span>
              </div>
            </div>
          </div>
          <span className={styles.note}>
            <IconRefresh size={17} />
            {fresh === 1
              ? t("Weak.Practice.OneFresh")
              : fresh > 1
                ? t("Weak.Practice.Fresh", { n: fresh })
                : t("Weak.Practice.NewOnes")}
          </span>
          <div className={styles.actions}>
            {pending.length > 0 && (
              <Button
                size="md"
                radius="xl"
                autoFocus
                rightSection={<IconArrowRight size={18} />}
                onClick={() => start()}
              >
                {t("Weak.Practice.More", { n: Math.min(pending.length, PRACTICE_SIZE) })}
              </Button>
            )}
            {done.length > 0 && (
              <Button
                variant="default"
                radius="xl"
                leftSection={<IconRefresh size={17} />}
                onClick={() => start(true)}
              >
                {t("Weak.Practice.ReviewDone")}
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Position({
  item,
  mark,
  onMark,
  onNext,
  onOpen,
  list,
}: {
  item: Example;
  mark: Mark | undefined;
  onMark: (mark: Mark) => void;
  onNext: () => void;
  onOpen: () => void;
  list: ReactNode;
}) {
  const { t } = useTranslation();
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const showDests = useAtomValue(showDestsAtom);
  const moveHighlight = useAtomValue(moveHighlightAtom);
  /** The result on screen; trying again clears it and keeps the position's mark. */
  const [view, setView] = useState(mark);
  const boardRef = useRef<HTMLDivElement>(null);
  /** The last wrong move; `onBoard` until its piece goes back. */
  const [wrong, setWrong] = useState<{
    move: NonNullable<ReturnType<typeof afterMove>>;
    onBoard: boolean;
  } | null>(null);
  useEffect(() => {
    if (!wrong?.onBoard) return;
    const timer = setTimeout(() => setWrong({ ...wrong, onBoard: false }), WRONG_MOVE_MS);
    return () => clearTimeout(timer);
  }, [wrong]);
  const pos = useMemo(() => positionFromFen(item.fen)[0], [item]);
  if (!pos) return null;

  const color = pos.turn;
  const best = item.best ? parseUci(item.best) : undefined;
  const arrow =
    view === "shown" && best && "from" in best
      ? [{ orig: makeSquare(best.from) as Key, dest: makeSquare(best.to) as Key, brush: "green" }]
      : [];
  // Once found, the best move stays on the board with its badge.
  const played =
    view === "solved" ? afterBest(item.fen, item.best) : wrong?.onBoard ? wrong.move : null;
  const squares = played ? chessgroundMove({ from: played.from, to: played.to }) : undefined;
  const marked = view === "solved" ? "cb-cls-best" : "cb-cls-blunder";
  const clock = clockAt(item);
  const kind = CLASSIFICATIONS.includes(item.kind as Classification)
    ? (item.kind as Classification)
    : null;

  const finish = (value: Mark) => {
    setView(value);
    onMark(value);
  };
  const retry = () => {
    setWrong(null);
    setView(undefined);
  };
  const play = (orig: Key, dest: Key) => {
    const from = parseSquare(orig)!;
    const to = parseSquare(dest)!;
    const rank = Math.floor(to / 8);
    const promotes = pos.board.get(from)?.role === "pawn" && (rank === 0 || rank === 7);
    // The board can't ask for a piece here: the engine's choice counts, or else a queen.
    const promotion = !promotes
      ? undefined
      : best && "from" in best && best.from === from && best.to === to
        ? best.promotion
        : "queen";
    const move = { from, to, promotion };
    const result = afterMove(item.fen, move);
    if (!result) return;
    playMoveSound(result.san, { live: true });
    if (isBest(item.fen, move, item.best)) {
      setWrong(null);
      finish("solved");
    } else setWrong({ move: result, onBoard: true });
  };

  return (
    <div className={styles.layout}>
      <div className={styles.board}>
        <div ref={boardRef} className={boardClasses.chessboard}>
          <div className={styles.clip}>
            <Chessground
              fen={played?.fen ?? item.fen}
              orientation={color}
              turnColor={played?.turn ?? color}
              coordinates={showCoordinates !== "no"}
              check={played ? played.check && played.turn : pos.isCheck() && color}
              lastMove={moveHighlight ? squares : undefined}
              highlight={{
                lastMove: true,
                check: true,
                custom: new Map(squares?.map((key) => [key, marked])),
              }}
              drawable={{ enabled: true, visible: true, autoShapes: arrow }}
              movable={{
                free: false,
                color: view || wrong?.onBoard ? undefined : color,
                dests: chessgroundDests(pos),
                showDests,
                events: { after: play },
              }}
            />
          </div>
          <BoardBadge
            classification={view === "solved" ? "best" : null}
            square={played?.to}
            orientation={color}
            containerRef={boardRef}
          />
        </div>
      </div>
      <div className={styles.side}>
        {list}
        <div
          className={styles.status}
          data-result={view === "solved" ? "right" : !view && wrong ? "wrong" : undefined}
          aria-live="polite"
        >
          {view === "solved" ? (
            <ClassificationIcon classification="best" size={44} title={false} />
          ) : view === "shown" ? (
            <IconBulb size={40} stroke={1.6} />
          ) : wrong ? (
            <IconX size={40} stroke={2} />
          ) : (
            <PieceComponent piece={{ role: "king", color }} size={48} />
          )}
          <div>
            <strong>
              {view === "solved"
                ? t("Weak.Practice.Right", { move: item.bestSan })
                : view === "shown"
                  ? t("Weak.Practice.Answer", { move: item.bestSan })
                  : wrong
                    ? t("Weak.Practice.NotBest", { move: wrong.move.san })
                    : t(color === "white" ? "Weak.Practice.White" : "Weak.Practice.Black")}
            </strong>
            <span>
              {view === "solved"
                ? t("Weak.Practice.PositionDone")
                : view === "shown"
                  ? t("Weak.Practice.ComesBack")
                  : wrong
                    ? t("Weak.Practice.TryAgain")
                    : t("Weak.Practice.Find")}
            </span>
          </div>
        </div>
        <div className={styles.game}>
          <div className={styles.played}>
            {kind && <ClassificationIcon classification={kind} size={30} title={false} />}
            <div>
              <b>{t("Weak.Practice.Played", { move: item.san })}</b>
              <span>
                {t("Weak.Practice.Against", {
                  opponent: item.game.opponent,
                  date: formatDayMonthYear(item.game.date),
                  // React escapes text itself; i18next would show the date's slashes as codes.
                  interpolation: { escapeValue: false },
                })}
              </span>
            </div>
          </div>
          <span className={styles.clock}>
            <IconClock size={17} />
            {clock === null
              ? t("Weak.Practice.NoClock")
              : t("Weak.Practice.Clock", { time: formatClock(clock) })}
          </span>
          {view && item.winBefore !== null && item.winAfter !== null && (
            <div className={styles.chances}>
              <span>{t("Weak.Practice.Chances")}</span>
              <div className={styles.between}>
                {t("Weak.Practice.With", { move: item.bestSan })}
                <b data-tone="good">{Math.round(item.winBefore)}%</b>
              </div>
              <div className={styles.between}>
                {t("Weak.Practice.With", { move: item.san })}
                <b data-tone="bad">{Math.round(item.winAfter)}%</b>
              </div>
            </div>
          )}
        </div>
        <div className={styles.actions}>
          {mark && (
            <Button
              size="md"
              radius="xl"
              autoFocus
              rightSection={<IconArrowRight size={18} />}
              onClick={onNext}
            >
              {t("Weak.Practice.Next")}
            </Button>
          )}
          {!view && wrong && (
            <Button
              variant="light"
              size="md"
              radius="xl"
              leftSection={<IconRefresh size={18} />}
              onClick={retry}
            >
              {t("Weak.Practice.Retry")}
            </Button>
          )}
          <div className={styles.secondary}>
            {view && (
              <Button
                variant="default"
                radius="xl"
                leftSection={<IconRefresh size={17} />}
                onClick={retry}
              >
                {t("Weak.Practice.Retry")}
              </Button>
            )}
            {!view && (
              <Button
                variant="default"
                radius="xl"
                leftSection={<IconBulb size={17} />}
                onClick={() => {
                  setWrong(null);
                  finish("shown");
                }}
              >
                {t("Weak.Practice.Show")}
              </Button>
            )}
            <Button
              variant="default"
              radius="xl"
              leftSection={<IconExternalLink size={17} />}
              onClick={onOpen}
            >
              {t("Weak.OpenGame")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
