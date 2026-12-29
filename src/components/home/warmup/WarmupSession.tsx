import { Button } from "@mantine/core";
import { IconCheck, IconChevronLeft, IconPlayerPlay, IconX } from "@tabler/icons-react";
import { useAtom, useSetAtom } from "jotai";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatClock } from "@/components/boards/Clock";
import { usePuzzleEngine } from "@/components/home/PersonalCardPanels/usePositionScore";
import { reviewsAtom } from "@/utils/accounts/practice";
import {
  firstPace,
  type Level,
  nextPace,
  nextPosition,
  type Pace,
  remember,
  type Score,
  type Stage,
  type WarmupPlan,
  type WarmupPosition,
  type WarmupResult,
  warmupSeenAtom,
} from "@/utils/accounts/warmup";
import { useNow } from "./useNow";
import type { WarmupData } from "./useWarmupData";
import css from "./Warmup.module.css";
import { type Answer, WarmupExercise } from "./WarmupExercise";
import { WarmupOpenings } from "./WarmupOpenings";

/** Each stage says what comes and starts by itself after this. */
const INTRO_MS = 3000;
/** Positions in a row left to run out of time before the session waits for the player. */
const AWAY = 2;

interface Run {
  stage: number;
  /** When the stage began, or null while it is introduced. */
  started: number | null;
  item: WarmupPosition | null;
  used: WarmupPosition[];
  marks: Record<Level, boolean[]>;
  pace: Pace;
  /** Positions in a row that ran out of time. */
  late: number;
  /** When the session stopped to wait for the player. */
  paused: number | null;
  /** Errors that went back to Puzzles. */
  missed: number;
}

const scoreOf = (marks: boolean[]): Score => ({
  right: marks.filter(Boolean).length,
  total: marks.length,
});

export function WarmupSession({
  data,
  plan,
  onClose,
  onDone,
}: {
  data: WarmupData;
  plan: WarmupPlan;
  onClose: () => void;
  onDone: (result: WarmupResult, missed: number) => void;
}) {
  const { t } = useTranslation();
  const engine = usePuzzleEngine();
  const { stages, seconds: budgets } = plan;
  const [seen, setSeen] = useAtom(warmupSeenAtom);
  const setReviews = useSetAtom(reviewsAtom);
  const [run, setRun] = useState<Run>(() => {
    const first = stages[0];
    const pace = first === "opening" ? { rung: 0, streak: 0 } : firstPace(first);
    const item = first === "opening" ? null : nextPosition(data.pool, first, pace, seen, []);
    return {
      stage: 0,
      started: Date.now(),
      item,
      used: item ? [item] : [],
      marks: { wake: [], see: [], decide: [] },
      pace,
      late: 0,
      paused: null,
      missed: 0,
    };
  });
  const { started, item, marks, paused } = run;
  const stage = stages[run.stage];
  const now = useNow(started !== null && paused === null, 500);
  const seconds = budgets[stage];
  const elapsed =
    started === null ? 0 : Math.min(seconds, Math.max(0, ((paused ?? now) - started) / 1000));
  const total = stages.reduce((sum, s) => sum + budgets[s], 0);
  const remaining = stages.slice(run.stage).reduce((sum, s) => sum + budgets[s], 0) - elapsed;

  const finish = (opening: Score) =>
    onDone(
      {
        at: Date.now(),
        minutes: plan.minutes,
        scores: {
          wake: scoreOf(marks.wake),
          see: scoreOf(marks.see),
          decide: scoreOf(marks.decide),
          opening,
        },
      },
      run.missed,
    );
  const nextStage = () => {
    if (run.stage + 1 === stages.length) return finish({ right: 0, total: 0 });
    setRun({ ...run, stage: run.stage + 1, started: null, item: null, late: 0, paused: null });
  };
  const start = () => {
    const begin = { ...run, started: Date.now(), late: 0 };
    if (stage === "opening") return setRun(begin);
    const pace = firstPace(stage);
    const first = nextPosition(data.pool, stage, pace, seen, run.used);
    // Positions from the same errors may have been used up by the level before.
    if (!first) return nextStage();
    setRun({ ...begin, pace, item: first, used: [...run.used, first] });
  };
  /** The next position, unless the level's time is over; `begun` moves with a pause. */
  const advance = (begun: number) => {
    if (stage === "opening") return;
    if (Date.now() - begun >= seconds * 1000) return nextStage();
    const following = nextPosition(data.pool, stage, run.pace, seen, run.used);
    if (!following) return nextStage();
    setRun({
      ...run,
      started: begun,
      item: following,
      used: [...run.used, following],
      paused: null,
      late: run.paused === null ? run.late : 0,
    });
  };
  const next = () => {
    if (started === null) return;
    if (run.late >= AWAY) return setRun({ ...run, item: null, paused: Date.now() });
    advance(started);
  };
  const answer = (value: Answer) => {
    if (!item || stage === "opening") return;
    const right = value === "right";
    setSeen((all) => remember(all, item.key, right));
    const { puzzle } = item;
    // It comes first in the next list of puzzles, as an error to review today.
    if (!right && puzzle)
      setReviews((all) => ({ ...all, [puzzle]: { hits: 0, last: Date.now() } }));
    setRun({
      ...run,
      marks: { ...marks, [stage]: [...marks[stage], right] },
      pace: nextPace(stage, run.pace, right),
      late: value === "late" ? run.late + 1 : 0,
      missed: run.missed + (!right && puzzle ? 1 : 0),
    });
  };

  const levels = stages.filter((s) => s !== "opening");
  const place =
    stage === "opening"
      ? t("Warmup.Stage.opening")
      : t("Warmup.LevelOf", {
          n: levels.indexOf(stage) + 1,
          total: levels.length,
          name: t("Warmup.Stage." + stage),
        });
  const track = (
    <div className={css.session}>
      <div className={css.between}>
        <b>{t("Warmup.Minutes", { n: Math.round(total / 60) })}</b>
        <span>{t("Warmup.Left", { time: formatClock(Math.ceil(remaining)) })}</span>
      </div>
      <div
        className={css.track}
        style={{ gridTemplateColumns: stages.map((s) => `${budgets[s] + 60}fr`).join(" ") }}
      >
        {stages.map((s, i) => (
          <div key={s} aria-current={i === run.stage ? "step" : undefined}>
            <div className={css.bar} data-done={i < run.stage || undefined}>
              <div
                style={{
                  width: `${i < run.stage ? 100 : i === run.stage ? (elapsed / seconds) * 100 : 0}%`,
                }}
              />
            </div>
            <span>{t("Warmup.Stage." + s)}</span>
          </div>
        ))}
      </div>
    </div>
  );
  const level = stage === "opening" ? [] : marks[stage];

  return (
    <div className={css.page}>
      <div className={css.header}>
        <Button
          variant="default"
          radius="xl"
          leftSection={<IconChevronLeft size={18} />}
          onClick={onClose}
        >
          {t("Warmup.Leave")}
        </Button>
        <h1>{t("Warmup.Title")}</h1>
        <span>{place}</span>
      </div>
      {started === null || paused !== null ? (
        <div className={css.center}>
          <section className={css.card}>
            {track}
            {paused !== null && started !== null ? (
              <Pause onResume={() => advance(started + Date.now() - paused)} />
            ) : (
              <Intro key={stage} stage={stage} onStart={start} />
            )}
          </section>
        </div>
      ) : stage === "opening" ? (
        <WarmupOpenings
          engine={engine}
          lines={data.openings}
          started={started}
          seconds={seconds}
          onDone={finish}
        >
          {track}
        </WarmupOpenings>
      ) : (
        item && (
          <WarmupExercise
            key={item.key}
            position={item}
            engine={engine}
            onAnswer={answer}
            onNext={next}
          >
            {track}
            {level.length > 0 && (
              <div className={css.marks} aria-label={t("Warmup.InLevel")}>
                {level.map((right, i) => (
                  <span key={i} data-right={right || undefined}>
                    {right ? (
                      <IconCheck size={16} stroke={2.6} />
                    ) : (
                      <IconX size={16} stroke={2.4} />
                    )}
                  </span>
                ))}
              </div>
            )}
          </WarmupExercise>
        )
      )}
    </div>
  );
}

/** What a stage is about; it starts by itself so the session keeps going. */
function Intro({ stage, onStart }: { stage: Stage; onStart: () => void }) {
  const { t } = useTranslation();
  const [begun] = useState(() => Date.now());
  const now = useNow(true);
  const left = Math.max(0, begun + INTRO_MS - now);
  useEffect(() => {
    if (left === 0) onStart();
    // Starts once, when the time is over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left === 0]);
  return (
    <>
      <div className={css.intro}>
        <h2>{t("Warmup.Stage." + stage)}</h2>
        <p>{t("Warmup.Intro." + stage)}</p>
      </div>
      <Button
        size="md"
        radius="xl"
        autoFocus
        leftSection={<IconPlayerPlay size={18} />}
        onClick={onStart}
      >
        {t("Warmup.StartIn", { n: Math.ceil(left / 1000) })}
      </Button>
    </>
  );
}

function Pause({ onResume }: { onResume: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <div className={css.intro}>
        <h2>{t("Warmup.Paused")}</h2>
        <p>{t("Warmup.PausedHint")}</p>
      </div>
      <Button size="md" radius="xl" autoFocus onClick={onResume}>
        {t("Warmup.Resume")}
      </Button>
    </>
  );
}
