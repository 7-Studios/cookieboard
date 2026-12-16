import { ActionIcon, Button, Group, Paper, Stack, Text } from "@mantine/core";
import { IconArrowBackUp, IconBulb, IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { useAtom } from "jotai";
import { useContext, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import useSWRImmutable from "swr/immutable";
import { useStore } from "zustand";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { CLASSIFICATION_COLORS } from "@/components/icons/classification/glyphs";
import { getOpening, getVariationLine } from "@/utils/chess";
import { ARROW_COLORS } from "@/chessground/arrows";
import { tacticPreviewAtom } from "@/state/tacticPreview";
import { missedTactic } from "@/utils/reports/tactics";
import { describeTactic, explainMove, moveLabel } from "@/utils/reports/coach";
import type { GameReport } from "@/utils/reports/format";
import { formatScore } from "@/utils/score";
import classes from "./report.module.css";

export function MoveCoach({ report }: { report: GameReport }) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const root = useStore(store, (s) => s.root);
  const position = useStore(store, (s) => s.position);
  const fen = useStore(store, (s) => s.currentNode().fen);
  const goToMove = useStore(store, (s) => s.goToMove);
  const ply = position.length;
  const move = report.classified[ply - 1];
  const onLine = position.every((index) => index === 0) && move?.fenAfter === fen;
  const [preview, setPreview] = useAtom(tacticPreviewAtom);
  const tactic = useMemo(() => (onLine && move ? missedTactic(move) : null), [move, onLine]);
  const showing = !!tactic && preview?.move === move;
  useEffect(() => {
    if (!showing) return;
    const clear = () => setPreview((current) => (current?.move === move ? null : current));
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") clear();
    };
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      clear();
    };
  }, [showing, move, setPreview]);
  const { data: opening } = useSWRImmutable(
    onLine && move?.classification === "book"
      ? ["opening", root.fen, ...getVariationLine(root, position)]
      : null,
    () => getOpening(root, position),
  );
  const jump = (n: number) => goToMove(Array(n).fill(0), { sound: true });
  if (!onLine || !move?.classification) {
    const branch = position.findIndex((index) => index !== 0);
    return (
      <Paper withBorder p="sm">
        <Group justify="space-between" gap="xs">
          <Text size="sm">{ply === 0 ? t("Coach.StartHint") : t("Coach.OffLine")}</Text>
          <Button
            size="compact-sm"
            variant="light"
            onClick={() => jump(branch >= 0 ? branch + 1 : 1)}
            disabled={!report.classified.length}
          >
            {ply === 0 ? t("Coach.Start") : t("Coach.Return")}
          </Button>
        </Group>
      </Paper>
    );
  }
  const category = move.classification;
  const color = showing ? ARROW_COLORS.orange : CLASSIFICATION_COLORS[category];
  const [first, second] = report.analysis[ply - 1]?.best ?? [];
  const response = report.analysis[ply]?.best[0];
  const playedBest = move.bestSan === move.san;
  const lines = [
    { label: t("Coach.TopLine"), line: first },
    playedBest
      ? { label: t("Coach.Alternative"), line: second }
      : { label: t("Coach.Reply"), line: response },
  ];
  return (
    <Paper withBorder p="sm" className={classes.coach} style={{ borderInlineStartColor: color }}>
      <Stack gap={6}>
        <Group justify="space-between" wrap="nowrap" gap="xs">
          <Group gap={6} aria-live="polite">
            {!showing && <ClassificationIcon classification={category} size={20} title={false} />}
            <Text fw={700} size="sm">
              {moveLabel(move, showing ? (move.bestSan ?? move.san) : move.san)}
            </Text>
            <Text size="sm" fw={700} c={color}>
              {showing ? t("Coach.TopLine") : t(`Classification.${category}`)}
            </Text>
          </Group>
          <Group gap={2} wrap="nowrap">
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t("Coach.Previous")}
              onClick={() => jump(ply - 1)}
            >
              <IconChevronLeft size={17} />
            </ActionIcon>
            <ActionIcon
              variant="subtle"
              color="gray"
              disabled={ply >= report.classified.length}
              aria-label={t("Coach.Next")}
              onClick={() => jump(ply + 1)}
            >
              <IconChevronRight size={17} />
            </ActionIcon>
          </Group>
        </Group>
        <Text size="sm" lh={1.45}>
          {showing && move.bestSan
            ? describeTactic(tactic, move.bestSan, t)
            : explainMove(report, move, t, opening, tactic)}
        </Text>
        {tactic && (
          <Button
            size="md"
            radius={16}
            leftSection={showing ? <IconArrowBackUp size={19} /> : <IconBulb size={19} />}
            color="orange"
            variant={showing ? "filled" : "light"}
            aria-pressed={showing}
            style={{ alignSelf: "flex-start" }}
            onClick={() => setPreview(showing ? null : { move, tactic })}
          >
            {showing ? t("Coach.Return") : t("Coach.Explain")}
          </Button>
        )}
        <details className={classes.coachDetails}>
          <summary>{t("Coach.Details")}</summary>
          {!showing && move.winBefore !== null && move.winAfter !== null && (
            <Group justify="space-between" gap={4} mt="xs">
              <Text size="xs" c="dimmed">
                {move.color === "white" ? t("Coach.WhiteWin") : t("Coach.BlackWin")}
              </Text>
              <Text size="xs" fw={600}>
                {move.winBefore.toFixed(1)}% → {move.winAfter.toFixed(1)}%
              </Text>
            </Group>
          )}
          {lines.map(({ label, line }) =>
            line?.sanMoves.length ? (
              <div key={label} className={classes.coachLine}>
                <Text size="xs" c="dimmed">
                  {label}
                </Text>
                <Text size="xs" fw={700}>
                  {formatScore(line.score.value)}
                </Text>
                <Text size="sm" fw={500} style={{ gridColumn: "1 / -1" }}>
                  {line.sanMoves.slice(0, 6).join("  ")}
                </Text>
              </div>
            ) : null,
          )}
          <Text size="xs" c="dimmed" mt={6}>
            {t("Coach.Perspective")}
          </Text>
        </details>
      </Stack>
    </Paper>
  );
}
