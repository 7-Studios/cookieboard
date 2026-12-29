import layout from "@/components/boards/BoardFrame.module.css";
import type { Key } from "@lichess-org/chessground/types";
import { Button, CloseButton, Modal } from "@mantine/core";
import {
  IconArrowBackUp,
  IconArrowRight,
  IconBulb,
  IconCheck,
  IconChevronLeft,
  IconClock,
  IconExternalLink,
  IconPlayerPlay,
  IconRefresh,
  IconX,
} from "@tabler/icons-react";
import { type Color, makeSquare, parseSquare, parseUci } from "chessops";
import { chessgroundDests, chessgroundMove } from "chessops/compat";
import { useAtom, useAtomValue } from "jotai";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWRImmutable from "swr/immutable";
import { Chessground } from "@/chessground/Chessground";
import { BoardPanel, PanelContent, PanelScroll } from "@/components/boards/BoardPanel";
import { BoardBadge } from "@/components/boards/BoardBadge";
import { formatClock } from "@/components/boards/Clock";
import EvalBar from "@/components/boards/EvalBar";
import PieceComponent from "@/components/common/Piece";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import {
  currentEvalOpenAtom,
  moveHighlightAtom,
  showCoordinatesAtom,
  showDestsAtom,
} from "@/state/atoms";
import boardClasses from "@/styles/Chessboard.module.css";
import {
  daysLeft,
  errorKey,
  PRACTICE_SIZE,
  practiceProgress,
  type Review,
  type Reviews,
  reviewsAtom,
  solve,
} from "@/utils/accounts/practice";
import {
  afterBest,
  afterMove,
  errorReport,
  type FollowUp,
  followUps,
  isBest,
  type Step,
  whyWrong,
} from "@/utils/accounts/practiceLines";
import type { Example } from "@/utils/accounts/weaknesses";
import { positionFromFen } from "@/utils/chessops";
import { CLASSIFICATIONS, type Classification } from "@/utils/classification/types";
import { formatDayMonthYear } from "@/utils/format";
import { explainMove } from "@/utils/reports/coach";
import type { GameReport } from "@/utils/reports/format";
import { playMoveSound } from "@/utils/sound";
import { PracticeTrack } from "./PracticeTrack";
import styles from "./StatsPractice.module.css";
import { useReviewText, useWhyText } from "./practiceText";
import { type FreeLine, useMoveGrade } from "./useMoveGrade";
import { usePositionScore, usePuzzleEngine } from "./usePositionScore";

/** The player's clock at the error, in seconds: clocks[k] is read after their move k + 1. */
export function clockAt({ game, ply }: Pick<Example, "game" | "ply">) {
  return game.clocks[Math.ceil(ply / 2) - 1] ?? null;
}

/** How long a wrong move stays on the board before the piece goes back. */
const WRONG_MOVE_MS = 700;
/** Before the opponent's reply, and between the moves of a line played on the board. */
const REPLY_MS = 700;
const LINE_MS = 900;

type Mark = "solved" | "shown";
interface Run {
  items: Example[];
  /** Every error known when the run started, to notice the ones analysed since. */
  known: Set<string>;
}

/** The next errors to train, or the last ones solved when none is left (or on request). */
function startRun(pool: Example[], reviews: Reviews, review = false): Run {
  const { pending, done } = practiceProgress(pool, reviews);
  return {
    items: (review || !pending.length ? done : pending).slice(0, PRACTICE_SIZE),
    known: new Set([...pending, ...done].map(errorKey)),
  };
}

interface PracticeProps {
  pool: Example[];
  onClose: () => void;
  onOpen: (e: Example) => void;
}

/** The practice over the page it was started from. */
export function StatsPractice({ pool, onClose, onOpen }: PracticeProps) {
  const { t } = useTranslation();
  const reviews = useAtomValue(reviewsAtom);
  if (!practiceProgress(pool, reviews).total) return null;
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
      <PracticeRun pool={pool} onClose={onClose} onOpen={onOpen} />
    </Modal>
  );
}

/**
 * Replays the player's own errors: find the move the engine preferred. Solved errors come
 * back for review some days later until they are learned (see `solve`). `pool` may grow while
 * games are analysed; the run on screen stays as it is and the new errors join the next one.
 */
export function PracticeRun({
  pool,
  onClose,
  onOpen,
  page = false,
}: PracticeProps & {
  /** Fills a page of its own, with a way back instead of a close button. */
  page?: boolean;
}) {
  const { t } = useTranslation();
  const reviewText = useReviewText();
  const engine = usePuzzleEngine();
  const [reviews, setReviews] = useAtom(reviewsAtom);
  const [run, setRun] = useState(() => startRun(pool, reviews));
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  /** Positions with a wrong move in this run: solving them starts their reviews over. */
  const [missed, setMissed] = useState<Record<string, true>>({});
  // One past the last position shows the summary.
  const [index, setIndex] = useState(0);
  const { items } = run;
  const item = items[index] as Example | undefined;
  const progress = practiceProgress(pool, reviews);
  const { pending, done, learned, total } = progress;
  const count = items.filter((e) => marks[errorKey(e)] === "solved").length;
  const fresh = pending.filter((e) => !run.known.has(errorKey(e))).length;

  const start = (review = false) => {
    setRun(startRun(pool, reviews, review));
    setMarks({});
    setMissed({});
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
    if (marks[key] === "solved") return;
    const clean = !missed[key] && marks[key] !== "shown";
    setMarks((m) => ({ ...m, [key]: value }));
    setReviews((all) => {
      if (value === "solved") return { ...all, [key]: solve(all[key], clean) };
      const { [key]: _, ...others } = all;
      return others;
    });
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
  const totals = t("Weak.Practice.LearnedOf", { n: learned, total });
  return (
    <div className={page ? styles.page : undefined}>
      <div className={styles.header}>
        {page && (
          <Button
            variant="default"
            radius="xl"
            leftSection={<IconChevronLeft size={18} />}
            onClick={onClose}
          >
            {t("Common.Back")}
          </Button>
        )}
        <h2>{t("Weak.Practice.Heading")}</h2>
        <span>{totals}</span>
        {!page && (
          <CloseButton size="lg" radius="xl" aria-label={t("Common.Close")} onClick={onClose} />
        )}
      </div>
      {item ? (
        <Position
          key={errorKey(item)}
          item={item}
          mark={marks[errorKey(item)]}
          review={reviews[errorKey(item)]}
          onMiss={() => setMissed((m) => ({ ...m, [errorKey(item)]: true }))}
          onMark={(value) => mark(item, value)}
          onNext={next}
          onOpen={() => onOpen(item)}
          list={list}
          page={page}
          engine={engine}
        />
      ) : (
        <div className={styles.summary}>
          {list}
          <div className={styles.status}>
            <div className={styles.result}>
              <strong>{t("Weak.Practice.Summary", { n: count, total: items.length })}</strong>
              {count < items.length && <span>{t("Weak.Practice.ShownReturn")}</span>}
              <PracticeTrack progress={progress} />
              <div className={styles.between}>
                <span>{totals}</span>
                <span>
                  {pending.length
                    ? t("Weak.Practice.Left", { n: pending.length })
                    : reviewText.next(progress.nextReview)}
                </span>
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
    </div>
  );
}

/** Beside the board: the same card as every other board on a page, plain in the window. */
function Side({
  page,
  actions,
  children,
}: {
  page: boolean;
  actions: ReactNode;
  children: ReactNode;
}) {
  if (!page)
    return (
      <div className={styles.side}>
        {children}
        {actions}
      </div>
    );
  return (
    <BoardPanel>
      <PanelContent only>
        <PanelScroll>{children}</PanelScroll>
      </PanelContent>
      {actions}
    </BoardPanel>
  );
}

function Position({
  item,
  mark,
  review,
  onMark,
  onMiss,
  onNext,
  onOpen,
  list,
  page,
  engine,
}: {
  item: Example;
  mark: Mark | undefined;
  review: Review | undefined;
  onMark: (mark: Mark) => void;
  onMiss: () => void;
  onNext: () => void;
  onOpen: () => void;
  list: ReactNode;
  page: boolean;
  engine: ReturnType<typeof usePuzzleEngine>;
}) {
  const { t } = useTranslation();
  const reviewText = useReviewText();
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const showDests = useAtomValue(showDestsAtom);
  const moveHighlight = useAtomValue(moveHighlightAtom);
  const [evalOpen, setEvalOpen] = useAtom(currentEvalOpenAtom);
  /** The result on screen; trying again clears it and keeps the position's mark. */
  const [view, setView] = useState(mark);
  const boardRef = useRef<HTMLDivElement>(null);
  /** The last wrong move; `onBoard` until its piece goes back. */
  const [wrong, setWrong] = useState<{ move: Step; onBoard: boolean } | null>(null);
  /** The rest of the line, while its next move is asked for; `replied` once the opponent moved. */
  const [chain, setChain] = useState<{ plan: FollowUp[]; at: number; replied: boolean } | null>(
    null,
  );
  /** The last right move of the line, `given` when the player asked for it. */
  const [landed, setLanded] = useState<{ step: Step; at: number; given: boolean } | null>(null);
  /** The move of the explanation on the board. */
  const [shown, setShown] = useState<{ index: number; playing: boolean } | null>(null);
  /** Moves tried freely, for both sides, once the best one is known. */
  const [free, setFree] = useState<FreeLine | null>(null);
  // Without the saved report the position can still be solved, only not explained.
  const { data: report } = useSWRImmutable(["error-report", errorKey(item), item.best], () =>
    errorReport(item),
  );
  const why = useMemo(() => (report ? whyWrong(report, item) : null), [report, item]);

  useEffect(() => {
    if (!wrong?.onBoard) return;
    const timer = setTimeout(() => setWrong({ ...wrong, onBoard: false }), WRONG_MOVE_MS);
    return () => clearTimeout(timer);
  }, [wrong]);
  useEffect(() => {
    if (!chain || chain.replied) return;
    const timer = setTimeout(() => {
      playMoveSound(chain.plan[chain.at].reply.san, { live: true });
      setChain({ ...chain, replied: true });
    }, REPLY_MS);
    return () => clearTimeout(timer);
  }, [chain]);
  useEffect(() => {
    if (!shown?.playing || !why) return;
    const index = shown.index + 1;
    const timer = setTimeout(() => {
      if (index < why.steps.length) playMoveSound(why.steps[index].san, { live: true });
      setShown({
        index: Math.min(index, why.steps.length - 1),
        playing: index < why.steps.length - 1,
      });
    }, LINE_MS);
    return () => clearTimeout(timer);
  }, [shown, why]);

  // What to solve now: the error itself or, once found, the next move of its line.
  const ask = chain?.replied ? chain.plan[chain.at] : null;
  const explained = shown ? why?.steps[shown.index] : undefined;
  // Once found, the best move stays on the board with its badge.
  const right = view === "solved" && !ask ? (landed?.step ?? afterBest(item.fen, item.best)) : null;
  const played =
    free?.steps[free.at] ??
    explained ??
    (wrong?.onBoard ? wrong.move : (right ?? ask?.reply ?? null));
  const boardFen = played?.fen ?? item.fen;
  const saved = report && (report.analysis[item.ply - 1]?.best[0]?.score ?? null);
  const grade = useMoveGrade(engine, free, report);
  const score = usePositionScore(
    engine,
    boardFen,
    free ? (grade.score ?? null) : boardFen === item.fen ? saved : null,
  );

  const pos = useMemo(() => positionFromFen(item.fen)[0], [item]);
  if (!pos) return null;
  const color = pos.turn;
  const due = review && daysLeft(review) === 0;
  const best = ask ? ask.best : item.best;
  const asking = !free && (ask || !view);
  // Both sides move freely once the answer is known, also from a move of the explanation.
  const exploring = !!free || (!!view && !chain);
  const square = best ? parseUci(best) : undefined;
  const arrow =
    view === "shown" && !shown && !free && square && "from" in square
      ? [
          {
            orig: makeSquare(square.from) as Key,
            dest: makeSquare(square.to) as Key,
            brush: "green",
          },
        ]
      : [];
  const tone = free
    ? grade.classification
    : explained || !played
      ? null
      : played === right
        ? "best"
        : wrong?.onBoard && "blunder";
  const squares = played ? chessgroundMove({ from: played.from, to: played.to }) : undefined;
  const board = positionFromFen(boardFen)[0] ?? pos;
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
    setChain(null);
    setLanded(null);
    setShown(null);
    setFree(null);
    setView(undefined);
  };
  const play = (orig: Key, dest: Key) => {
    const from = parseSquare(orig)!;
    const to = parseSquare(dest)!;
    const rank = Math.floor(to / 8);
    const promotes = board.board.get(from)?.role === "pawn" && (rank === 0 || rank === 7);
    // The board can't ask for a piece here: the engine's choice counts, or else a queen.
    const promotion = !promotes
      ? undefined
      : asking && square && "from" in square && square.from === from && square.to === to
        ? square.promotion
        : "queen";
    const move = { from, to, promotion };
    const step = afterMove(boardFen, move);
    if (!step) return;
    playMoveSound(step.san, { live: true });
    if (exploring) {
      const before = free
        ? free.steps.slice(0, free.at + 1)
        : shown && why
          ? why.steps.slice(0, shown.index + 1)
          : [];
      setShown(null);
      setFree({
        from: free?.from ?? (shown ? item.fen : boardFen),
        steps: [...before, step],
        at: before.length,
      });
      return;
    }
    // Any checkmate is as good as the engine's.
    if (!isBest(boardFen, move, best) && !step.san.endsWith("#")) {
      // The error itself is already solved here: another move of the line can be tried out.
      if (ask) return setFree({ from: boardFen, steps: [step], at: 0 });
      setWrong({ move: step, onBoard: true });
      onMiss();
      return;
    }
    setWrong(null);
    const plan = chain?.plan ?? (report ? followUps(report, item) : []);
    const at = ask && chain ? chain.at + 1 : 0;
    setLanded({ step, at, given: false });
    setChain(at < plan.length && !step.san.endsWith("#") ? { plan, at, replied: false } : null);
    if (!ask) finish("solved");
  };
  const showAnswer = () => {
    setWrong(null);
    setFree(null);
    if (ask && chain) {
      playMoveSound(ask.own.san, { live: true });
      setLanded({ step: ask.own, at: chain.at + 1, given: true });
      setChain(null);
    } else finish("shown");
  };

  const status = (): [string, string] => {
    if (wrong && !view)
      return [t("Weak.Practice.NotBest", { move: wrong.move.san }), t("Weak.Practice.TryAgain")];
    if (chain && free)
      return [t("Weak.Practice.NotLine", { move: free.steps[0].san }), t("Weak.Practice.TryAgain")];
    if (chain)
      return [
        t("Weak.Practice.KeepGoing"),
        chain.replied
          ? t("Weak.Practice.FindNext", { move: chain.plan[chain.at].reply.san })
          : t("Weak.Practice.Replying"),
      ];
    if (view === "solved")
      return [
        landed?.given
          ? t("Weak.Practice.LineAnswer", { move: landed.step.san })
          : landed?.at
            ? t("Weak.Practice.LineDone")
            : t("Weak.Practice.Right", { move: landed?.step.san ?? item.bestSan }),
        reviewText.after(review),
      ];
    if (view === "shown")
      return [t("Weak.Practice.Answer", { move: item.bestSan }), t("Weak.Practice.ComesBack")];
    return [
      t(color === "white" ? "Weak.Practice.White" : "Weak.Practice.Black"),
      due ? t("Weak.Practice.FindAgain") : t("Weak.Practice.Find"),
    ];
  };
  const [title, detail] = status();
  const failed = (wrong && !view) || (chain && free);
  // Playing the game's own error again shows its punishment, which doesn't give the answer away.
  const repeated =
    !view &&
    wrong?.move.san === item.san &&
    (why?.reason.kind === "loses" || why?.reason.kind === "allowsMate");

  const actions = (
    <div className={styles.actions}>
      {mark && !chain && (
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
      {failed && !chain && (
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
        {view && !chain && (
          <Button
            variant="default"
            radius="xl"
            leftSection={<IconRefresh size={17} />}
            onClick={retry}
          >
            {t("Weak.Practice.Retry")}
          </Button>
        )}
        {(!view || chain) && (
          <Button
            variant="default"
            radius="xl"
            disabled={chainWaiting(chain)}
            leftSection={<IconBulb size={17} />}
            onClick={showAnswer}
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
  );

  return (
    <div className={styles.layout}>
      <div className={page ? layout.stage : styles.stage}>
        <div className={page ? layout.frame : styles.unframed}>
          <div className={page ? layout.row : styles.unframed}>
            <div className={styles.eval} onClick={() => !evalOpen && setEvalOpen(true)}>
              {evalOpen && <EvalBar score={score} orientation={color} />}
            </div>
            <div className={styles.board}>
              <div ref={boardRef} className={boardClasses.chessboard}>
                <div className={styles.clip}>
                  <Chessground
                    fen={boardFen}
                    orientation={color}
                    turnColor={played?.turn ?? color}
                    coordinates={showCoordinates !== "no"}
                    check={played ? played.check && played.turn : pos.isCheck() && color}
                    lastMove={moveHighlight ? squares : undefined}
                    highlight={{
                      lastMove: true,
                      check: true,
                      custom: new Map(tone ? squares?.map((key) => [key, `cb-cls-${tone}`]) : []),
                    }}
                    drawable={{ enabled: true, visible: true, autoShapes: arrow }}
                    movable={{
                      free: false,
                      color: exploring
                        ? board.turn
                        : asking && !chainWaiting(chain) && !wrong?.onBoard && !shown
                          ? color
                          : undefined,
                      dests: chessgroundDests(board),
                      showDests,
                      events: { after: play },
                    }}
                  />
                </div>
                <BoardBadge
                  classification={free ? grade.classification : tone === "best" ? "best" : null}
                  analysing={grade.pending}
                  square={played?.to}
                  orientation={color}
                  containerRef={boardRef}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
      <Side page={page} actions={actions}>
        {list}
        <div
          className={styles.status}
          data-result={failed ? "wrong" : view === "solved" ? "right" : undefined}
          aria-live="polite"
        >
          {failed ? (
            <IconX size={40} stroke={2} />
          ) : view === "solved" ? (
            <ClassificationIcon classification="best" size={44} title={false} />
          ) : view === "shown" ? (
            <IconBulb size={40} stroke={1.6} />
          ) : (
            <PieceComponent piece={{ role: "king", color }} size={48} />
          )}
          <div>
            <strong>{title}</strong>
            <span>{detail}</span>
          </div>
        </div>
        {/* The window has less room: the card waits for a first move and takes the explanation's place. */}
        {(free || (page && exploring && !board.isEnd())) && (
          <div className={styles.why}>
            <b>{t("Weak.Free.Title")}</b>
            <p>{t("Weak.Free.Hint")}</p>
            {free && (
              <>
                <Line
                  steps={free.steps}
                  color={color}
                  current={free.at}
                  onPick={(at) => {
                    playMoveSound(free.steps[at].san, { live: true });
                    setFree({ ...free, at });
                  }}
                />
                <Button
                  variant="light"
                  radius="xl"
                  leftSection={<IconArrowBackUp size={17} />}
                  onClick={() => setFree(null)}
                >
                  {t("Weak.Free.Back")}
                </Button>
              </>
            )}
          </div>
        )}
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
        </div>
        {why && !chain && (view || repeated) && (page || !free) && (
          <Why
            item={item}
            why={why}
            report={report!}
            shown={shown?.index ?? null}
            onShow={(index, playing) => {
              setFree(null);
              if (index === null) return setShown(null);
              setWrong(wrong && { ...wrong, onBoard: false });
              playMoveSound(why.steps[index].san, { live: true });
              setShown({ index, playing });
            }}
          />
        )}
        {view && !chain && item.winBefore !== null && item.winAfter !== null && (
          <div className={styles.chances}>
            <span>{t("Weak.Practice.Chances")}</span>
            <div>
              <div className={styles.between}>
                {t("Weak.Practice.With", { move: item.bestSan })}
                <b data-tone="good">{Math.round(item.winBefore)}%</b>
              </div>
              <div className={styles.between}>
                {t("Weak.Practice.With", { move: item.san })}
                <b data-tone="bad">{Math.round(item.winAfter)}%</b>
              </div>
            </div>
          </div>
        )}
      </Side>
    </div>
  );
}

/** Whether the opponent is about to reply, so there is nothing to play yet. */
const chainWaiting = (chain: { replied: boolean } | null) => !!chain && !chain.replied;

/** Why the game's move was an error: a sentence and the line behind it, to follow on the board. */
/** Moves to click through, the opponent's in another color. */
function Line({
  steps,
  color,
  current,
  onPick,
}: {
  steps: Step[];
  /** The player's side. */
  color: Color;
  current: number | null;
  onPick: (index: number) => void;
}) {
  return (
    <div className={styles.line}>
      {steps.map((step, i) => (
        <button
          key={i}
          type="button"
          data-reply={step.turn === color || undefined}
          aria-current={i === current || undefined}
          onClick={() => onPick(i)}
        >
          {step.san}
        </button>
      ))}
    </div>
  );
}

function Why({
  item,
  why,
  report,
  shown,
  onShow,
}: {
  item: Example;
  why: NonNullable<ReturnType<typeof whyWrong>>;
  report: GameReport;
  shown: number | null;
  onShow: (index: number | null, playing: boolean) => void;
}) {
  const { t } = useTranslation();
  const whyText = useWhyText();
  const move = why.missed ? why.steps[0].san : item.san;
  return (
    <div className={styles.why}>
      <b>{t("Weak.Why.Title", { move: item.san })}</b>
      <p>{whyText(why.reason, move) ?? explainMove(report, report.classified[item.ply - 1], t)}</p>
      <Line
        steps={why.steps}
        color={item.fen.split(" ")[1] === "b" ? "black" : "white"}
        current={shown}
        onPick={(index) => onShow(index, false)}
      />
      <Button
        variant="light"
        radius="xl"
        leftSection={shown === null ? <IconPlayerPlay size={17} /> : <IconArrowBackUp size={17} />}
        onClick={() => (shown === null ? onShow(0, why.steps.length > 1) : onShow(null, false))}
      >
        {shown === null ? t("Weak.Why.Watch") : t("Weak.Why.Back")}
      </Button>
    </div>
  );
}
