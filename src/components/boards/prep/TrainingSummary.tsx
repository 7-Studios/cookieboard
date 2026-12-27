import { Button, Group, Loader, Text, Tooltip, UnstyledButton } from "@mantine/core";
import {
  IconArrowBackUp,
  IconBulb,
  IconChevronLeft,
  IconRefresh,
  IconTarget,
  IconZoomCheck,
} from "@tabler/icons-react";
import { useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";
import useSWRImmutable from "swr/immutable";
import { useStore } from "zustand";
import { commands } from "@/bindings";
import { PanelContent } from "@/components/boards/BoardPanel";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import type { Training } from "@/state/training";
import { positionKey, summarizeTraining } from "@/utils/accounts/trainingSummary";
import { moveLabel } from "@/utils/reports/coach";
import type { GameReport } from "@/utils/reports/format";
import { lineSteps } from "@/utils/accounts/practiceLines";
import { PersonHeader } from "./PersonHeader";
import css from "./prep.module.css";
import { checked } from "@/utils/reports/archive";

export interface SummaryActions {
  repeat: () => void;
  playAgain: () => void;
  /** From the position before this many moves of the game. */
  playFrom: (ply: number) => void;
  takeBack: (() => void) | null;
  review: () => void;
  back: () => void;
}

/** What a game against a profile leaves to learn, and the ways to go on. */
export function TrainingSummary({
  training,
  moves,
  initialFen,
  report,
  analysing,
  actions,
}: {
  training: Training;
  moves: string[];
  initialFen: string;
  report: GameReport | null;
  analysing: boolean;
  actions: SummaryActions;
}) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const result = useStore(store, (s) => s.headers.result);
  const goToMove = useStore(store, (s) => s.goToMove);
  const color = training.rivalWhite ? "black" : "white";
  const steps = useMemo(() => lineSteps(initialFen, moves), [initialFen, moves]);
  const start = training.start.length;

  const { data: opening } = useSWRImmutable(["trainingOpening", initialFen, ...moves], async () =>
    commands
      .getOpeningFromFens([initialFen, ...steps.map((s) => s.fen)])
      .then((r) => (r.status === "ok" ? r.data : "")),
  );
  // The first position of the game that none of the opponent's games had.
  const { data: left } = useSWRImmutable(
    ["trainingLeft", training.memory, initialFen, ...moves],
    async () => {
      // Index -1 is the position before the first move: a game that starts outside the
      // known positions never leaves them.
      for (let i = start - 1; i < steps.length; i++) {
        const fen = i < 0 ? initialFen : steps[i].fen;
        const here = checked(
          await commands.positionHistory(training.memory, fen, training.rivalWhite),
        );
        if (!here) return null;
        if (!(here.tally.wins + here.tally.draws + here.tally.losses)) return i < start ? null : i;
      }
      return null;
    },
  );
  const summary = useMemo(
    () =>
      report ? summarizeTraining(report, color, training.start.length, training.helped) : null,
    [report, color, training],
  );
  const helped = new Set(training.helped);
  const before = (ply: number) => (ply ? steps[ply - 1].fen : initialFen).split(" ");
  const label = (ply: number) =>
    `${before(ply)[5]}${before(ply)[1] === "b" ? "..." : "."} ${steps[ply]?.san ?? ""}`;
  const own = steps.filter((_, i) => i >= start && before(i)[1] === color[0]).length;
  const title =
    result === "1/2-1/2"
      ? t("Prep.Summary.Drew")
      : result === "1-0" || result === "0-1"
        ? t((result === "1-0") === (color === "white") ? "Prep.Summary.Won" : "Prep.Summary.Lost")
        : t("Prep.Summary.Ended");

  const assisted = training.mode === "assisted";
  const numbers: [string, string | number, string?][] = [
    [
      t("Prep.Summary.Accuracy"),
      summary?.accuracy == null ? "–" : summary.accuracy.toFixed(1),
      t("Prep.Summary.AccuracyHint"),
    ],
    [t("Prep.Summary.Mistakes"), summary ? summary.mistakes : "–"],
    [t("Prep.Summary.Blunders"), summary ? summary.blunders : "–"],
  ];
  if (assisted)
    numbers.push(
      [t("Prep.Summary.Hints"), training.hints],
      [t("Prep.Summary.Takebacks"), training.takebacks],
    );
  if (training.restarts) numbers.push([t("Prep.Summary.Restarts"), training.restarts]);
  const first = summary?.moments.length ? Math.min(...summary.moments.map((m) => m.ply)) - 1 : null;

  return (
    <PanelContent only>
      <div className={css.prep}>
        <div className={css.scroll}>
          <PersonHeader
            player={training.player}
            site={training.site}
            details={t(assisted ? "Prep.Mode.Assisted" : "Prep.Mode.Simulation")}
          />
          <div>
            <h2 className={css.heading} style={{ fontSize: "1.5rem" }}>
              {title}
            </h2>
            <span className={css.quiet}>
              {[
                opening,
                start > 0 && t("Prep.Summary.From", { move: label(start - 1) }),
                t(own === 1 ? "Prep.Summary.MoveOne" : "Prep.Summary.Moves", { n: own }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
          <div className={css.numbers}>
            {numbers.map(([name, value, hint]) => (
              <Tooltip key={name} label={hint} disabled={!hint} multiline maw={280}>
                <div>
                  <strong>{value}</strong>
                  <span className={css.quiet}>{name}</span>
                </div>
              </Tooltip>
            ))}
          </div>
          {left != null && steps[left] && (
            <Text size="sm" c="dimmed">
              {t("Prep.Summary.Left", { move: label(left) })}
            </Text>
          )}
          {analysing && (
            <Group gap="xs" role="status">
              <Loader size="xs" />
              <Text size="sm" c="dimmed">
                {t("Prep.Summary.Analysing")}
              </Text>
            </Group>
          )}
          {summary && own > 0 && (
            <section className={css.section}>
              <h3 className={css.heading}>{t("Prep.Summary.Critical")}</h3>
              {summary.moments.length === 0 && (
                <span className={css.quiet}>{t("Prep.Summary.NoMistakes")}</span>
              )}
              {summary.moments.map((m) => (
                <Group key={m.ply} gap={4} wrap="nowrap">
                  <UnstyledButton
                    className={css.moment}
                    onClick={() => goToMove(Array(m.ply).fill(0), { sound: true })}
                  >
                    <ClassificationIcon classification={m.classification!} size={22} />
                    <span>
                      <b>{moveLabel(m)}</b>
                      {m.bestSan && (
                        <span className={css.quiet}>
                          {" "}
                          {t("Prep.Summary.Better", { san: m.bestSan })}
                        </span>
                      )}
                      {m === summary.biggest && summary.moments.length > 1 && (
                        <span className={css.quiet}> · {t("Prep.Summary.Biggest")}</span>
                      )}
                    </span>
                    {helped.has(positionKey(m.fenBefore)) && (
                      <Tooltip label={t("Prep.Summary.Helped")}>
                        <IconBulb size={16} color="var(--cb-text-secondary)" />
                      </Tooltip>
                    )}
                  </UnstyledButton>
                  <Tooltip label={t("Prep.Summary.Practice", { move: moveLabel(m) })}>
                    <Button
                      variant="default"
                      size="compact-sm"
                      px={8}
                      aria-label={t("Prep.Summary.Practice", { move: moveLabel(m) })}
                      onClick={() => actions.playFrom(m.ply - 1)}
                    >
                      <IconTarget size={16} />
                    </Button>
                  </Tooltip>
                </Group>
              ))}
              {assisted && summary.unaided !== null && summary.aidedMoves > 0 && (
                <span className={css.quiet}>
                  {t("Prep.Summary.Unaided", {
                    n: summary.aidedMoves,
                    accuracy: summary.unaided.toFixed(1),
                  })}
                </span>
              )}
            </section>
          )}
        </div>
        <div className={css.footer}>
          <Button size="lg" leftSection={<IconRefresh size={20} />} onClick={actions.repeat}>
            {t(start ? "Prep.Summary.Repeat" : "Prep.Summary.Again")}
          </Button>
          <div className={css.actions}>
            {first !== null && (
              <Button
                variant="default"
                leftSection={<IconTarget size={18} />}
                onClick={() => actions.playFrom(first)}
              >
                {t("Prep.Summary.FirstMistake")}
              </Button>
            )}
            <Button
              variant="default"
              leftSection={<IconZoomCheck size={18} />}
              // The review opens with the report that is being made.
              loading={analysing}
              onClick={actions.review}
              style={first === null && !actions.takeBack ? { gridColumn: "1 / -1" } : undefined}
            >
              {t("Prep.Summary.Review")}
            </Button>
            {actions.takeBack && (
              <Button
                variant="default"
                leftSection={<IconArrowBackUp size={18} />}
                onClick={actions.takeBack}
                style={first !== null ? { gridColumn: "1 / -1" } : undefined}
              >
                {t("Prep.Summary.TakeBack")}
              </Button>
            )}
          </div>
          <Group justify="space-between" gap="xs">
            <Button
              variant="subtle"
              color="gray"
              size="compact-md"
              leftSection={<IconChevronLeft size={16} />}
              onClick={actions.back}
            >
              {t("Prep.Summary.Back")}
            </Button>
            {start > 0 && (
              <Button variant="subtle" color="gray" size="compact-md" onClick={actions.playAgain}>
                {t("Prep.Summary.AgainStart")}
              </Button>
            )}
          </Group>
        </div>
      </div>
    </PanelContent>
  );
}
