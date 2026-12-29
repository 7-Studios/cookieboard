import { Button } from "@mantine/core";
import { IconArrowRight, IconClock, IconPlayerSkipForward } from "@tabler/icons-react";
import type { NormalMove } from "chessops";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BoardPanel, PanelContent, PanelScroll } from "@/components/boards/BoardPanel";
import { afterMove, type Step } from "@/utils/accounts/practiceLines";
import { ANSWER_SECONDS, type WarmupPosition } from "@/utils/accounts/warmup";
import type { LocalEngine } from "@/utils/engines";
import { playMoveSound } from "@/utils/sound";
import { checkAnswer } from "./checkAnswer";
import { useNow } from "./useNow";
import css from "./Warmup.module.css";
import { WarmupBoard } from "./WarmupBoard";

/** How long the result stays before the next position. */
const RIGHT_MS = { wake: 900, see: 1200, decide: 2200 };
const WRONG_MS = 3000;
/** A wrong move goes back before the answer is shown. */
const BACK_MS = 700;

export type Answer = "right" | "wrong" | "late";

/** One position of a level: answer in time, see the result, and the next one comes by itself. */
export function WarmupExercise({
  position,
  engine,
  onAnswer,
  onNext,
  children,
}: {
  position: WarmupPosition;
  engine: LocalEngine | null;
  onAnswer: (answer: Answer) => void;
  onNext: () => void;
  /** Shown below the task: the level's marks so far. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { level, kind, color, fen } = position;
  const limit = ANSWER_SECONDS[level] * 1000;
  const [started] = useState(() => Date.now());
  const [move, setMove] = useState<Step | null>(null);
  const [result, setResult] = useState<Answer | null>(null);
  /** The wrong move went back, and the answer is on the board. */
  const [back, setBack] = useState(false);
  const now = useNow(!move && !result);
  const left = Math.max(0, started + limit - now);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const finish = (answer: Answer) => {
    setResult(answer);
    if (answer !== "right" && !move) setBack(true);
    onAnswer(answer);
  };
  const late = left === 0 && !move && !result;
  useEffect(() => {
    if (late) finish("late");
    // Only the clock running out ends the position here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [late]);
  useEffect(() => {
    if (!result) return;
    const next = setTimeout(onNext, result === "right" ? RIGHT_MS[level] : WRONG_MS);
    const undo = result === "wrong" ? setTimeout(() => setBack(true), BACK_MS) : undefined;
    return () => {
      clearTimeout(next);
      clearTimeout(undo);
    };
    // The next position waits for the result only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const play = (played: NormalMove) => {
    if (move || result) return;
    const step = afterMove(fen, played);
    if (!step) return;
    playMoveSound(step.san, { live: true });
    setMove(step);
    void checkAnswer(engine, position, step).then((right) => {
      if (alive.current) finish(right ? "right" : "wrong");
    });
  };

  const onBoard = back ? null : move;
  const punish = kind === "punish";
  const task = (): [string, string] => {
    const answer = position.bestSan;
    if (result === "right" && move)
      return [
        t("Warmup.Right", { move: move.san }),
        level === "decide" && position.alsoGood ? t("Warmup.AnyGood") : t("Warmup.KeepGoing"),
      ];
    if (result === "late") return [t("Warmup.Late"), t("Warmup.Answer", { move: answer })];
    if (result && move)
      return [
        t("Warmup.Wrong", { move: move.san }),
        t(level === "decide" ? "Warmup.GoodAnswer" : "Warmup.Answer", { move: answer }),
      ];
    if (result) return [t("Warmup.Skipped"), t("Warmup.Answer", { move: answer })];
    if (punish) return [t("Warmup.Punish"), t("Warmup.PunishHint", { move: position.played.san })];
    return [
      t(color === "white" ? "Weak.Practice.White" : "Weak.Practice.Black"),
      level === "decide"
        ? t("Warmup.Task.decide")
        : level === "see"
          ? t("Warmup.Task.see")
          : t(kind === "mate1" ? "Warmup.Task.mate1" : "Warmup.Task.free"),
    ];
  };
  const [title, detail] = task();
  const { winBefore, winAfter, san } = position.played;

  return (
    <div className={css.layout}>
      <div className={css.stage}>
        <WarmupBoard
          fen={onBoard?.fen ?? fen}
          orientation={color}
          last={onBoard?.uci ?? position.last}
          tone={onBoard && result ? (result === "right" ? "best" : "blunder") : null}
          badge={
            onBoard && result === "right" ? (onBoard.uci === position.best ? "best" : "good") : null
          }
          checking={!!move && !result}
          answer={back ? position.best : null}
          expected={position.best}
          active={!move && !result}
          onMove={play}
        />
      </div>
      <BoardPanel>
        <PanelContent only>
          <PanelScroll>
            {children}
            <div
              className={css.task}
              data-result={result && (result === "right" ? "right" : "wrong")}
              aria-live="polite"
            >
              <strong>{title}</strong>
              <span>{detail}</span>
              {!result && (
                <div className={css.timer}>
                  <IconClock size={18} />
                  <div className={css.bar}>
                    <div style={{ width: `${(left / limit) * 100}%` }} />
                  </div>
                  <b>{t("Warmup.Seconds", { n: Math.ceil(left / 1000) })}</b>
                </div>
              )}
            </div>
            {result && level === "decide" && winBefore !== null && winAfter !== null && (
              <div className={css.played}>
                <b>{t("Weak.Practice.Played", { move: san })}</b>
                <span>
                  {t("Warmup.Chances", {
                    before: Math.round(winBefore),
                    after: Math.round(winAfter),
                  })}
                </span>
              </div>
            )}
          </PanelScroll>
        </PanelContent>
        {result ? (
          <Button
            variant="light"
            size="md"
            radius="xl"
            rightSection={<IconArrowRight size={18} />}
            onClick={onNext}
          >
            {t("Weak.Practice.Next")}
          </Button>
        ) : (
          <Button
            variant="subtle"
            color="gray"
            size="md"
            radius="xl"
            disabled={!!move}
            leftSection={<IconPlayerSkipForward size={18} />}
            onClick={() => finish("wrong")}
          >
            {t("Warmup.Skip")}
          </Button>
        )}
      </BoardPanel>
    </div>
  );
}
