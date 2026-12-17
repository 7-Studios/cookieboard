import type { Key } from "@lichess-org/chessground/types";
import {
  Badge,
  Box,
  Button,
  Group,
  HoverCard,
  Paper,
  Progress,
  Stack,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconArrowDownRight,
  IconArrowRight,
  IconArrowUpRight,
  IconCircleCheck,
  IconInfoCircle,
  IconPuzzle,
  IconTargetOff,
} from "@tabler/icons-react";
import { makeSquare, parseUci } from "chessops";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Chessground } from "@/chessground/Chessground";
import type { Accuracy } from "@/utils/accounts/accuracy";
import { useOpenAccountGame } from "@/utils/accounts/openGame";
import { percent, type Game } from "@/utils/accounts/stats";
import {
  bySpeed,
  MIN_ANALYZED,
  trend,
  weaknesses,
  type Example,
  type Finding,
  type TiltReason,
  type TrendKey,
} from "@/utils/accounts/weaknesses";
import { StatsPractice } from "./StatsPractice";
import { Heading } from "./StatsHeading";
import css from "../AccountStats.module.css";

const fixed = (n: number) => n.toFixed(1);

function Trend({ direction, before }: { direction: number; before: string }) {
  const { t } = useTranslation();
  const Icon =
    direction > 0 ? IconArrowUpRight : direction < 0 ? IconArrowDownRight : IconArrowRight;
  const label =
    direction > 0 ? "Weak.Trend.Better" : direction < 0 ? "Weak.Trend.Worse" : "Weak.Trend.Same";
  return (
    <Tooltip label={t(label, { before })}>
      <Box
        component="span"
        c={direction > 0 ? "teal" : direction < 0 ? "red" : "dimmed"}
        style={{ display: "inline-flex" }}
        tabIndex={0}
        aria-label={t(label, { before })}
      >
        <Icon size={16} />
      </Box>
    </Tooltip>
  );
}

function ExampleChip({ example, onOpen }: { example: Example; onOpen: (e: Example) => void }) {
  const { t } = useTranslation();
  const best = example.best ? parseUci(example.best) : undefined;
  const color = example.ply % 2 ? "white" : "black";
  const move = Math.ceil(example.ply / 2) + (color === "white" ? ". " : "... ") + example.san;
  return (
    <HoverCard openDelay={150} position="top" shadow="md" withinPortal>
      <HoverCard.Target>
        <UnstyledButton
          onClick={() => onOpen(example)}
          style={{
            border: "1px solid var(--mantine-color-default-border)",
            borderRadius: 10,
            padding: "4px 10px",
            fontSize: "0.8rem",
          }}
        >
          <Group gap={6} wrap="nowrap">
            <b>{move}</b>
            <span style={{ color: "var(--mantine-color-dimmed)" }}>
              {t("Weak.Versus", { opponent: example.game.opponent })}
            </span>
            {example.tilt && (
              <Badge size="xs" color="grape" variant="light">
                {t("Tilt.Tab")}
              </Badge>
            )}
          </Group>
        </UnstyledButton>
      </HoverCard.Target>
      <HoverCard.Dropdown p={6}>
        <Box w={192} h={192}>
          <Chessground
            fen={example.fen}
            orientation={color}
            coordinates={false}
            viewOnly
            drawable={{
              enabled: false,
              visible: true,
              autoShapes:
                best && "from" in best
                  ? [
                      {
                        orig: makeSquare(best.from) as Key,
                        dest: makeSquare(best.to) as Key,
                        brush: "green",
                      },
                    ]
                  : [],
            }}
          />
        </Box>
        <Text size="xs" mt={6} maw={192}>
          {t("Weak.ExampleHint", {
            played: example.san,
            best: example.bestSan ?? "?",
            date: example.game.date,
          })}
        </Text>
      </HoverCard.Dropdown>
    </HoverCard>
  );
}

export function StatsWeaknesses({
  games,
  previous,
  scores,
  context,
}: {
  games: Game[];
  previous: Game[] | null;
  scores: Map<string, Accuracy>;
  context: Map<Game, TiltReason>;
}) {
  const { t } = useTranslation();
  const report = useMemo(() => weaknesses(games, scores, context), [games, scores, context]);
  const before = useMemo(
    () => (previous ? weaknesses(previous, scores, context).profile : null),
    [previous, scores, context],
  );
  const speeds = useMemo(() => bySpeed(games, scores, context), [games, scores, context]);
  const [practice, setPractice] = useState<Example[] | null>(null);
  const open = useOpenAccountGame();
  const openExample = (e: Example) => {
    void open(e.game, e.ply).then((found) => {
      if (!found) notifications.show({ color: "red", message: t("Weak.NotFound") });
    });
  };
  const { findings, analyzed, profile, detailed } = report;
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
      case "theme":
        return t("Weak.ThemeText." + f.theme, { count: f.count, share: percent(f.share) });
      case "tilt":
        return t("Weak.TiltText", {
          count: f.count,
          share: percent(f.share),
          afterBlunder: f.afterBlunder,
          context: f.context,
        });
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
  const format = (key: TrendKey, value: number) =>
    key === "accuracy"
      ? fixed(value) + "%"
      : key.endsWith("PerGame")
        ? fixed(value)
        : percent(value);
  const metric = (key: TrendKey, label: string, value: number | null, hint?: string) => {
    const change = value === null ? null : trend(profile, before, key);
    return (
      <Paper withBorder p="sm" key={key}>
        <small>
          {label}
          {hint && (
            <Tooltip multiline w={260} label={hint}>
              <IconInfoCircle size={14} tabIndex={0} />
            </Tooltip>
          )}
        </small>
        <Group gap={6} align="center">
          <strong>{value === null ? "—" : format(key, value)}</strong>
          {change && <Trend direction={change.direction} before={format(key, change.before)} />}
        </Group>
      </Paper>
    );
  };
  const worst = [...report.errors].sort(
    (a, b) => (b.winBefore ?? 0) - (b.winAfter ?? 0) - ((a.winBefore ?? 0) - (a.winAfter ?? 0)),
  );
  const speedLabel = (s: string) =>
    ({
      blitz: t("TimeControl.Blitz"),
      rapid: t("TimeControl.Rapid"),
      bullet: t("TimeControl.Bullet"),
      ultra_bullet: t("TimeControl.UltraBullet"),
      classical: t("TimeControl.Classical"),
      correspondence: t("TimeControl.Correspondence"),
      daily: t("Home.Personal.Daily"),
    })[s] ?? t("Common.Unknown");
  return (
    <Stack gap="md">
      <Paper withBorder className={css.card}>
        <Heading
          icon={<IconTargetOff />}
          extra={
            <Group gap="sm">
              <small>{t("Weak.Sample", { n: analyzed, total: games.length })}</small>
              {worst.length > 0 && (
                <Button
                  size="compact-sm"
                  radius="xl"
                  leftSection={<IconPuzzle size={14} />}
                  onClick={() => setPractice(worst.slice(0, 20))}
                >
                  {t("Weak.PracticeAll")}
                </Button>
              )}
            </Group>
          }
        >
          {t("Weak.Title")}
          <Tooltip multiline w={320} label={t("Weak.Method")}>
            <IconInfoCircle size={16} tabIndex={0} />
          </Tooltip>
        </Heading>
        {analyzed < MIN_ANALYZED && (
          <small>{t("Weak.NeedAnalysis", { n: MIN_ANALYZED, analyzed })}</small>
        )}
        {analyzed >= MIN_ANALYZED && detailed < analyzed && (
          <small>{t("Weak.Indexing", { n: detailed, total: analyzed })}</small>
        )}
        {previous && <small>{t("Weak.Trend.Window", { n: previous.length })}</small>}
        {findings.length ? (
          <Stack gap="md">
            {findings.map((f, i) => (
              <Stack key={i} gap={6}>
                <Group gap="sm" wrap="nowrap" align="flex-start">
                  <Badge
                    w={74}
                    style={{ flexShrink: 0 }}
                    variant="light"
                    color={f.severity === "high" ? "red" : "orange"}
                  >
                    {t("Weak." + (f.severity === "high" ? "High" : "Medium"))}
                  </Badge>
                  <span style={{ flex: 1 }}>{text(f)}</span>
                  {f.pool.length > 0 && (
                    <Tooltip label={t("Weak.PracticeThese", { n: f.pool.length })}>
                      <Button
                        variant="subtle"
                        size="compact-xs"
                        aria-label={t("Weak.PracticeThese", { n: f.pool.length })}
                        onClick={() => setPractice(f.pool)}
                      >
                        <IconPuzzle size={16} />
                      </Button>
                    </Tooltip>
                  )}
                </Group>
                {f.examples.length > 0 && (
                  <Group gap={6} pl={86}>
                    {f.examples.map((e) => (
                      <ExampleChip key={e.game.at + ":" + e.ply} example={e} onOpen={openExample} />
                    ))}
                  </Group>
                )}
              </Stack>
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
            {profile.phases.map((p) => {
              const old = before?.phases.find((b) => b.phase === p.phase)?.accuracy;
              const delta = p.accuracy !== null && old != null ? p.accuracy - old : null;
              return (
                <div key={p.phase}>
                  <Group justify="space-between" gap={4} mb={6}>
                    <small style={{ textTransform: "capitalize" }}>
                      {phase(p.phase)} · {p.games}
                    </small>
                    <Group gap={4}>
                      <b>{p.accuracy === null ? "—" : fixed(p.accuracy) + "%"}</b>
                      {delta !== null && (
                        <Trend
                          direction={Math.abs(delta) < 2 ? 0 : Math.sign(delta)}
                          before={fixed(old!) + "%"}
                        />
                      )}
                    </Group>
                  </Group>
                  <Progress size="sm" value={p.accuracy ?? 0} />
                </div>
              );
            })}
          </div>
          <div className={css.metrics}>
            {metric("accuracy", t("Stats.Accuracy"), profile.accuracy)}
            {metric("blundersPerGame", t("Weak.BlundersPerGame"), profile.blundersPerGame)}
            {metric(
              "missesPerGame",
              t("Weak.MissesPerGame"),
              profile.missesPerGame,
              t("Weak.MissesHint"),
            )}
            {metric(
              "conversion",
              t("Weak.Conversion"),
              profile.conversion,
              t("Weak.ConversionHint", { n: profile.winning }),
            )}
            {metric("lowRate", t("Weak.LowClock"), profile.lowRate, t("Weak.LowClockHint"))}
            {metric("tiltShare", t("Weak.TiltShare"), profile.tiltShare, t("Weak.TiltHint"))}
            {metric("score", t("Weak.Score"), profile.score)}
          </div>
          {profile.themes.some((th) => th.count > 0) && (
            <Stack gap={8}>
              <small>{t("Weak.ThemesTitle")}</small>
              {[...profile.themes]
                .filter((th) => th.count > 0)
                .sort((a, b) => b.count - a.count)
                .map((th) => {
                  const old = before?.themes.find((b) => b.theme === th.theme);
                  return (
                    <div key={th.theme}>
                      <Group justify="space-between" gap={4} mb={4}>
                        <small>{t("Weak.Theme." + th.theme)}</small>
                        <Group gap={4}>
                          <small>
                            {th.count} · {percent(th.share)}
                          </small>
                          {old && (
                            <Trend
                              direction={
                                Math.abs(th.share - old.share) < 0.05
                                  ? 0
                                  : th.share > old.share
                                    ? -1
                                    : 1
                              }
                              before={percent(old.share)}
                            />
                          )}
                        </Group>
                      </Group>
                      <Progress size="xs" value={th.share * 100} color="orange" />
                    </div>
                  );
                })}
            </Stack>
          )}
        </Paper>
      )}
      {speeds.length > 1 && (
        <Paper withBorder className={css.card}>
          <Heading icon={<IconTargetOff />}>{t("Weak.BySpeed")}</Heading>
          <div className={css.tableWrap}>
            <table className={css.table}>
              <thead>
                <tr>
                  <th>{t("Board.Database.TimeControl")}</th>
                  <th>{t("Common.Games")}</th>
                  <th>{t("Stats.Accuracy")}</th>
                  <th>{t("Weak.BlundersPerGame")}</th>
                  <th>{t("Weak.MissesPerGame")}</th>
                  <th>{t("Weak.LowClock")}</th>
                  <th>{t("Weak.TopTheme")}</th>
                </tr>
              </thead>
              <tbody>
                {speeds.map((s) => (
                  <tr key={s.speed}>
                    <td>{speedLabel(s.speed)}</td>
                    <td>
                      {s.analyzed}/{s.games}
                    </td>
                    <td>{s.profile.accuracy === null ? "—" : fixed(s.profile.accuracy) + "%"}</td>
                    <td>
                      {s.profile.blundersPerGame === null ? "—" : fixed(s.profile.blundersPerGame)}
                    </td>
                    <td>
                      {s.profile.missesPerGame === null ? "—" : fixed(s.profile.missesPerGame)}
                    </td>
                    <td>{s.profile.lowRate === null ? "—" : percent(s.profile.lowRate)}</td>
                    <td style={{ textAlign: "left" }}>
                      {s.topTheme ? t("Weak.Theme." + s.topTheme) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Paper>
      )}
      {practice && (
        <StatsPractice
          errors={practice}
          onClose={() => setPractice(null)}
          onOpen={(e) => {
            setPractice(null);
            openExample(e);
          }}
        />
      )}
    </Stack>
  );
}
