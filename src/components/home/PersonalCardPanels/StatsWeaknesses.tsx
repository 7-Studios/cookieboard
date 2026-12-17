import { Badge, Group, Paper, Progress, Stack, Tooltip } from "@mantine/core";
import { IconCircleCheck, IconInfoCircle, IconTargetOff } from "@tabler/icons-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { Accuracy } from "@/utils/accounts/accuracy";
import { percent, type Game } from "@/utils/accounts/stats";
import { MIN_ANALYZED, weaknesses, type Finding } from "@/utils/accounts/weaknesses";
import { Heading } from "./StatsHeading";
import css from "../AccountStats.module.css";

const fixed = (n: number) => n.toFixed(1);

export function StatsWeaknesses({
  games,
  scores,
}: {
  games: Game[];
  scores: Map<string, Accuracy>;
}) {
  const { t } = useTranslation();
  const report = useMemo(() => weaknesses(games, scores), [games, scores]);
  const { findings, analyzed, profile } = report;
  const phase = (p: string) => t("Weak.Phase." + p);
  const color = (c: string) =>
    c === "white" ? t("Home.Personal.AsWhite") : t("Home.Personal.AsBlack");
  const text = (f: Finding) => {
    switch (f.kind) {
      case "phase":
        return t("Weak.PhaseText", {
          phase: phase(f.phase),
          accuracy: fixed(f.accuracy),
          best: phase(f.best),
          bestAccuracy: fixed(f.bestAccuracy),
        });
      case "blunders":
        return t("Weak.BlundersText", { share: percent(f.share), perGame: fixed(f.perGame) });
      case "misses":
        return t("Weak.MissesText", { total: f.total, perGame: fixed(f.perGame) });
      case "conversion":
        return t("Weak.ConversionText", { lost: f.lost, total: f.total });
      case "clock":
        return t("Weak.ClockText", { low: percent(f.low), normal: percent(f.normal) });
      case "color":
        return t("Weak.ColorText", {
          weak: color(f.weak),
          score: percent(f.score),
          other: percent(f.other),
        });
      case "opening":
        return t("Weak.OpeningText", {
          name: f.name,
          color: color(f.color).toLowerCase(),
          score: percent(f.score),
          games: f.games,
          average: percent(f.average),
        });
    }
  };
  const metric = (label: string, value: string, hint?: string) => (
    <Paper withBorder p="sm">
      <small>
        {label}
        {hint && (
          <Tooltip multiline w={260} label={hint}>
            <IconInfoCircle size={14} tabIndex={0} />
          </Tooltip>
        )}
      </small>
      <strong>{value}</strong>
    </Paper>
  );
  return (
    <Stack gap="md">
      <Paper withBorder className={css.card}>
        <Heading
          icon={<IconTargetOff />}
          extra={<small>{t("Weak.Sample", { n: analyzed, total: games.length })}</small>}
        >
          {t("Weak.Title")}
          <Tooltip multiline w={300} label={t("Weak.Method")}>
            <IconInfoCircle size={16} tabIndex={0} />
          </Tooltip>
        </Heading>
        {analyzed < MIN_ANALYZED && (
          <small>{t("Weak.NeedAnalysis", { n: MIN_ANALYZED, analyzed })}</small>
        )}
        {findings.length ? (
          <Stack gap="xs">
            {findings.map((f, i) => (
              <Group key={i} gap="sm" wrap="nowrap" align="flex-start">
                <Badge
                  w={74}
                  style={{ flexShrink: 0 }}
                  variant="light"
                  color={f.severity === "high" ? "red" : "orange"}
                >
                  {t("Weak." + (f.severity === "high" ? "High" : "Medium"))}
                </Badge>
                <span>{text(f)}</span>
              </Group>
            ))}
          </Stack>
        ) : (
          analyzed >= MIN_ANALYZED && (
            <Group gap="xs">
              <IconCircleCheck size={18} color="var(--win)" />
              <span>{t("Weak.None")}</span>
            </Group>
          )
        )}
      </Paper>
      {analyzed > 0 && (
        <Paper withBorder className={css.card}>
          <Heading icon={<IconTargetOff />}>{t("Weak.Profile")}</Heading>
          <div className={css.trio}>
            {profile.phases.map((p) => (
              <div key={p.phase}>
                <Group justify="space-between" gap={4} mb={6}>
                  <small style={{ textTransform: "capitalize" }}>
                    {phase(p.phase)} · {p.games}
                  </small>
                  <b>{p.accuracy === null ? "—" : fixed(p.accuracy) + "%"}</b>
                </Group>
                <Progress size="sm" value={p.accuracy ?? 0} />
              </div>
            ))}
          </div>
          <div className={css.metrics}>
            {metric(
              t("Weak.BlundersPerGame"),
              profile.blundersPerGame === null ? "—" : fixed(profile.blundersPerGame),
            )}
            {metric(
              t("Weak.MissesPerGame"),
              profile.missesPerGame === null ? "—" : fixed(profile.missesPerGame),
              t("Weak.MissesHint"),
            )}
            {metric(
              t("Weak.Conversion"),
              profile.conversion === null ? "—" : percent(profile.conversion),
              t("Weak.ConversionHint", { n: profile.winning }),
            )}
            {metric(
              t("Weak.LowClock"),
              profile.lowRate === null
                ? "—"
                : percent(profile.lowRate) +
                    (profile.otherRate === null ? "" : " / " + percent(profile.otherRate)),
              t("Weak.LowClockHint"),
            )}
          </div>
        </Paper>
      )}
    </Stack>
  );
}
