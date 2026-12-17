import type { Key } from "@lichess-org/chessground/types";
import { Box, Button, HoverCard, Paper, Text, Tooltip, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconAlertTriangle,
  IconArrowDownRight,
  IconArrowRight,
  IconArrowsExchange,
  IconArrowsSplit2,
  IconArrowUpRight,
  IconBook,
  IconChartLine,
  IconChess,
  IconChessKnight,
  IconCircleCheck,
  IconCirclePlus,
  IconClock,
  IconCrown,
  IconFlame,
  IconInfoCircle,
  IconLinkOff,
  IconPin,
  IconPlayerPlayFilled,
  IconPuzzle,
  IconTarget,
  IconTargetOff,
  IconTrophy,
  type Icon,
} from "@tabler/icons-react";
import { makeSquare, parseUci } from "chessops";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Chessground } from "@/chessground/Chessground";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import type { Accuracy } from "@/utils/accounts/accuracy";
import { useOpenAccountGame } from "@/utils/accounts/openGame";
import { percent, type Game } from "@/utils/accounts/stats";
import {
  bySpeed,
  MIN_ANALYZED,
  seriesTrend,
  smooth,
  trend,
  weaknesses,
  type Example,
  type Finding,
  type Profile,
  type TiltReason,
  type TrendKey,
} from "@/utils/accounts/weaknesses";
import { CLASSIFICATIONS, type Classification } from "@/utils/classification/types";
import type { Theme } from "@/utils/reports/themes";
import { StatsPractice } from "./StatsPractice";
import { Heading } from "./StatsHeading";
import css from "../AccountStats.module.css";
import styles from "./StatsWeaknesses.module.css";

const fixed = (n: number) => n.toFixed(1);

const THEME_ICONS: Record<Theme, Icon> = {
  allowedMate: IconCrown,
  missedMate: IconCrown,
  hanging: IconLinkOff,
  allowedFork: IconArrowsSplit2,
  missedFork: IconArrowsSplit2,
  missedPin: IconPin,
  missedMaterial: IconCirclePlus,
  badTrade: IconArrowsExchange,
  other: IconChess,
};
/** Themes where the opponent got the chance; the others are chances the player let go. */
const ALLOWED = new Set<Theme>(["allowedMate", "allowedFork", "hanging", "badTrade"]);
const themeTone = (theme: Theme) =>
  theme === "other"
    ? "var(--cb-text-muted)"
    : ALLOWED.has(theme)
      ? "var(--cb-error)"
      : "var(--cb-caramel)";

function findingIcon(f: Finding): Icon {
  switch (f.kind) {
    case "phase":
      return IconChartLine;
    case "blunders":
      return IconAlertTriangle;
    case "misses":
      return IconTarget;
    case "theme":
      return THEME_ICONS[f.theme];
    case "tilt":
      return IconFlame;
    case "conversion":
      return IconTrophy;
    case "clock":
      return IconClock;
    case "color":
      return IconChessKnight;
    case "opening":
      return IconBook;
  }
}

type Status = "fix" | "watch" | "good";

function Trend({ direction, before }: { direction: number; before: string }) {
  const { t } = useTranslation();
  const Arrow =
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
        <Arrow size={18} />
      </Box>
    </Tooltip>
  );
}

function Sparkline({ series, lowerIsBetter }: { series?: number[]; lowerIsBetter?: boolean }) {
  const { t } = useTranslation();
  const direction = seriesTrend(series, lowerIsBetter);
  if (!series || !direction) return null;
  const points = smooth(series);
  const min = Math.min(...points),
    max = Math.max(...points);
  const range = max - min || 1;
  const path = points
    .map((v, i) => {
      const x = 2 + (i * 92) / (points.length - 1);
      const y = 30 - ((v - min) / range) * 26;
      return (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    })
    .join(" ");
  const tone =
    direction === "worsening"
      ? "var(--cb-error)"
      : direction === "improving"
        ? "var(--cb-success)"
        : "var(--cb-text-muted)";
  return (
    <div className={styles.spark}>
      <svg width={96} height={34} viewBox="0 0 96 34" aria-hidden>
        <path
          d={path}
          fill="none"
          stroke={tone}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span style={{ color: tone }}>
        {direction === "stable" ? "● " : direction === "improving" ? "▼ " : "▲ "}
        {t("Weak.Series." + direction)}
      </span>
    </div>
  );
}

function ExampleChip({ example, onOpen }: { example: Example; onOpen: (e: Example) => void }) {
  const { t } = useTranslation();
  const best = example.best ? parseUci(example.best) : undefined;
  const color = example.ply % 2 ? "white" : "black";
  const move = Math.ceil(example.ply / 2) + (color === "white" ? ". " : "... ") + example.san;
  const kind = CLASSIFICATIONS.includes(example.kind as Classification)
    ? (example.kind as Classification)
    : null;
  return (
    <HoverCard openDelay={150} position="top" shadow="md" withinPortal>
      <HoverCard.Target>
        <UnstyledButton className={styles.chip} onClick={() => onOpen(example)}>
          {kind && <ClassificationIcon classification={kind} size={22} title={false} />}
          <b>{move}</b>
          <span>{t("Weak.Versus", { opponent: example.game.opponent })}</span>
          {example.tilt && <IconFlame size={14} color="var(--cb-error)" aria-label="tilt" />}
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

function Ring({ value, tone }: { value: number | null; tone: string }) {
  const r = 42,
    c = 2 * Math.PI * r;
  return (
    <svg width={100} height={100} viewBox="0 0 100 100" style={{ flexShrink: 0 }} aria-hidden>
      <circle cx={50} cy={50} r={r} fill="none" stroke="var(--cb-surface-high)" strokeWidth={9} />
      <circle
        cx={50}
        cy={50}
        r={r}
        fill="none"
        stroke={tone}
        strokeWidth={9}
        strokeLinecap="round"
        strokeDasharray={`${(c * (value ?? 0)) / 100} ${c}`}
        transform="rotate(-90 50 50)"
      />
      <text
        x={50}
        y={50}
        textAnchor="middle"
        dominantBaseline="central"
        fill="var(--cb-text)"
        fontSize={20}
        fontWeight={700}
      >
        {value === null ? "—" : fixed(value) + "%"}
      </text>
    </svg>
  );
}

/** How a profile value reads at a glance, or null for values with no fixed target. */
function status(key: TrendKey, profile: Profile): Status | null {
  const v = profile[key];
  if (v == null) return null;
  switch (key) {
    case "blundersPerGame":
    case "missesPerGame":
      return v >= 0.8 ? "fix" : v >= 0.4 ? "watch" : "good";
    case "conversion":
      return v < 0.65 ? "fix" : v < 0.8 ? "watch" : "good";
    case "tiltShare":
      return v >= 0.35 ? "fix" : v >= 0.2 ? "watch" : "good";
    case "score":
      return v < 0.4 ? "fix" : v < 0.5 ? "watch" : "good";
    case "lowRate": {
      const other = profile.otherRate;
      if (!other) return null;
      return v >= other * 2 ? "fix" : v >= other * 1.5 ? "watch" : "good";
    }
    default:
      return null;
  }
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
        return t("Weak.ThemeText." + f.theme, { n: f.count, share: percent(f.share) });
      case "tilt":
        return t("Weak.TiltText", {
          errors: f.count,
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
  /** Card title, big number and the line under it. */
  const headline = (f: Finding): [string, string, string] => {
    switch (f.kind) {
      case "phase":
        return [
          t("Weak.Name.phase", { phase: phase(f.phase) }),
          fixed(f.accuracy) + "%",
          t("Weak.Label.phase", { best: phase(f.best), accuracy: fixed(f.bestAccuracy) }),
        ];
      case "blunders":
        return [t("Weak.Name.blunders"), fixed(f.perGame), t("Weak.Label.blunders")];
      case "misses":
        return [t("Weak.Name.misses"), fixed(f.perGame), t("Weak.Label.misses")];
      case "theme":
        return [
          t("Weak.Theme." + f.theme),
          String(f.count),
          t("Weak.Label.theme", { share: percent(f.share) }),
        ];
      case "tilt":
        return [t("Weak.Name.tilt"), percent(f.share), t("Weak.Label.tilt", { n: f.count })];
      case "conversion":
        return [t("Weak.Name.conversion"), f.lost + "/" + f.total, t("Weak.Label.conversion")];
      case "clock":
        return [
          t("Weak.Name.clock"),
          percent(f.low),
          t("Weak.Label.clock", { normal: percent(f.normal) }),
        ];
      case "color":
        return [
          t("Weak.Name.color", { color: color(f.weak).toLowerCase() }),
          percent(f.score),
          t("Weak.Label.color", { other: percent(f.other) }),
        ];
      case "opening":
        return [
          f.name,
          percent(f.score),
          t("Weak.Label.opening", { n: f.games, average: percent(f.average) }),
        ];
    }
  };
  const practiceButton = (pool: Example[], label = t("Weak.PracticeThese", { n: pool.length })) =>
    pool.length > 0 && (
      <Button
        className={styles.practice}
        variant="light"
        size="xs"
        radius="xl"
        leftSection={<IconPuzzle size={14} />}
        onClick={() => setPractice(pool)}
      >
        {label}
      </Button>
    );
  const chips = (examples: Example[]) =>
    examples.length > 0 && (
      <div className={styles.chips}>
        {examples.map((e) => (
          <ExampleChip key={e.game.at + ":" + e.ply} example={e} onOpen={openExample} />
        ))}
      </div>
    );
  const format = (key: TrendKey, value: number) =>
    key === "accuracy"
      ? fixed(value) + "%"
      : key.endsWith("PerGame")
        ? fixed(value)
        : percent(value);
  const kpis: { key: TrendKey; label: string; hint?: string }[] = [
    { key: "accuracy", label: t("Stats.Accuracy") },
    { key: "blundersPerGame", label: t("Weak.BlundersPerGame") },
    { key: "missesPerGame", label: t("Weak.MissesPerGame"), hint: t("Weak.MissesHint") },
    {
      key: "conversion",
      label: t("Weak.Conversion"),
      hint: t("Weak.ConversionHint", { n: profile.winning }),
    },
    { key: "lowRate", label: t("Weak.LowClock"), hint: t("Weak.LowClockHint") },
    { key: "tiltShare", label: t("Weak.TiltShare"), hint: t("Weak.TiltHint") },
    { key: "score", label: t("Weak.Score") },
  ];
  // Too few analyzed games give no verdict, so both colors read the same way.
  const statuses = kpis.map((k) => (analyzed >= MIN_ANALYZED ? status(k.key, profile) : null));
  const glance = (s: Status) => statuses.filter((x) => x === s).length;
  const measured = profile.phases.filter((p) => p.accuracy !== null);
  const weakest =
    analyzed >= MIN_ANALYZED && measured.length > 1
      ? measured.reduce((a, b) => (b.accuracy! < a.accuracy! ? b : a)).phase
      : null;
  const strongest =
    analyzed >= MIN_ANALYZED && measured.length > 1
      ? measured.reduce((a, b) => (b.accuracy! > a.accuracy! ? b : a)).phase
      : null;
  const themes = [...profile.themes].filter((th) => th.count > 0).sort((a, b) => b.count - a.count);
  const topTheme = themes[0]?.count ?? 1;
  const worst = [...report.errors].sort(
    (a, b) => (b.winBefore ?? 0) - (b.winAfter ?? 0) - ((a.winBefore ?? 0) - (a.winAfter ?? 0)),
  );
  const tilt = findings.find((f) => f.kind === "tilt");
  const cards = findings.filter((f) => f.kind !== "tilt");
  const high = findings.filter((f) => f.severity === "high").length;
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
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section className={styles.panel}>
        <div className={styles.header}>
          <div className={styles.title}>
            <div className={styles.emblem}>
              <IconTarget size={22} />
            </div>
            <div>
              <h3>
                {t("Weak.Title")}
                <Tooltip multiline w={320} label={t("Weak.Method")}>
                  <IconInfoCircle size={16} tabIndex={0} color="var(--cb-text-muted)" />
                </Tooltip>
              </h3>
              <p>
                {t("Weak.Sample", { n: analyzed, total: games.length })}
                {findings.length > 0 &&
                  " · " + t("Weak.Counts", { high, medium: findings.length - high })}
              </p>
            </div>
          </div>
          {worst.length > 0 && (
            <Button
              radius="xl"
              leftSection={<IconPlayerPlayFilled size={14} />}
              onClick={() => setPractice(worst.slice(0, 20))}
            >
              {t("Weak.PracticeAll")}
            </Button>
          )}
        </div>
        {analyzed < MIN_ANALYZED && (
          <div className={styles.empty}>
            <div className={styles.icon}>
              <IconChartLine size={18} />
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
              <strong>{t("Weak.NotEnough", { n: analyzed, total: MIN_ANALYZED })}</strong>
              <p className={styles.text}>{t("Weak.NeedAnalysis", { n: MIN_ANALYZED, analyzed })}</p>
              <div className={styles.track}>
                <div
                  style={{
                    width: (analyzed / MIN_ANALYZED) * 100 + "%",
                    background: "var(--cb-caramel)",
                  }}
                />
              </div>
            </div>
          </div>
        )}
        {analyzed >= MIN_ANALYZED && detailed < analyzed && (
          <p className={styles.sub}>{t("Weak.Indexing", { n: detailed, total: analyzed })}</p>
        )}
        {cards.length > 0 && (
          <div className={styles.grid}>
            {cards.map((f, i) => {
              const Glyph = findingIcon(f);
              const [name, big, label] = headline(f);
              return (
                <article key={i} className={styles.card} data-severity={f.severity}>
                  <div className={styles.cardTop}>
                    <div className={styles.cardName}>
                      <div className={styles.icon}>
                        <Glyph size={18} />
                      </div>
                      <span title={name}>{name}</span>
                    </div>
                    <span className={styles.badge}>
                      <i />
                      {t("Weak." + (f.severity === "high" ? "High" : "Medium"))}
                    </span>
                  </div>
                  <div className={styles.headline}>
                    <div>
                      <div className={styles.big}>{big}</div>
                      <div className={styles.label}>{label}</div>
                    </div>
                    <Sparkline series={f.series} lowerIsBetter={f.lowerIsBetter} />
                  </div>
                  {f.kind === "phase" && (
                    <div className={styles.bars}>
                      {profile.phases.map((p) => (
                        <div key={p.phase}>
                          <span style={{ textTransform: "capitalize" }}>{phase(p.phase)}</span>
                          <div className={styles.track}>
                            <div
                              style={{
                                width: (p.accuracy ?? 0) + "%",
                                background:
                                  p.phase === f.phase ? "var(--tone)" : "var(--cb-text-muted)",
                              }}
                            />
                          </div>
                          <b>{p.accuracy === null ? "—" : fixed(p.accuracy) + "%"}</b>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className={styles.text}>{text(f)}</p>
                  {chips(f.examples)}
                  {practiceButton(f.pool)}
                </article>
              );
            })}
          </div>
        )}
        {tilt?.kind === "tilt" && (
          <article
            className={styles.tilt}
            style={{ "--tilt": "var(--cb-error)" } as React.CSSProperties}
          >
            <div>
              <div className={styles.cardName}>
                <div
                  className={styles.icon}
                  style={{ "--tone": "var(--cb-error)" } as React.CSSProperties}
                >
                  <IconFlame size={18} />
                </div>
                <span>{t("Weak.Name.tilt")}</span>
              </div>
              <div className={styles.big} style={{ marginTop: 14 }}>
                {percent(tilt.share)}
              </div>
              <div className={styles.label}>{t("Weak.Label.tilt", { n: tilt.count })}</div>
              <Sparkline series={tilt.series} lowerIsBetter={tilt.lowerIsBetter} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className={styles.split} role="img" aria-label={t("Weak.TiltSplit")}>
                <div style={{ flex: tilt.afterBlunder || 0.001, background: "var(--cb-error)" }} />
                <div style={{ flex: tilt.context || 0.001, background: "var(--cb-caramel)" }} />
              </div>
              <div className={styles.legend}>
                <div>
                  <i style={{ background: "var(--cb-error)" }} />
                  <div>
                    <b>{tilt.afterBlunder}</b>
                    <small>{t("Weak.Tilt.AfterBlunder")}</small>
                  </div>
                </div>
                <div>
                  <i style={{ background: "var(--cb-caramel)" }} />
                  <div>
                    <b>{tilt.context}</b>
                    <small>{t("Weak.Tilt.Context")}</small>
                  </div>
                </div>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {chips(tilt.examples)}
              <p className={styles.text}>{t("Weak.Tilt.Tip")}</p>
              {practiceButton(tilt.pool, t("Weak.Tilt.Practice"))}
            </div>
          </article>
        )}
        {!findings.length && analyzed >= MIN_ANALYZED && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <IconCircleCheck size={18} color="var(--cb-success)" />
            <span>{t("Weak.None")}</span>
          </div>
        )}
      </section>
      {analyzed > 0 && (
        <section className={styles.panel}>
          <div className={styles.header}>
            <div className={styles.title}>
              <div className={styles.emblem}>
                <IconChartLine size={22} />
              </div>
              <div>
                <h3>{t("Weak.Profile")}</h3>
                {previous && <p>{t("Weak.Trend.Window", { n: previous.length })}</p>}
              </div>
            </div>
          </div>
          <div className={styles.phases}>
            {profile.phases.map((p) => {
              const tag = p.phase === weakest ? "weakest" : p.phase === strongest ? "best" : null;
              const old = before?.phases.find((b) => b.phase === p.phase)?.accuracy;
              const delta = p.accuracy !== null && old != null ? p.accuracy - old : null;
              const tone =
                tag === "weakest"
                  ? "var(--cb-warning)"
                  : tag === "best"
                    ? "var(--cb-success)"
                    : "var(--cb-caramel)";
              return (
                <div key={p.phase} className={styles.phase} data-tag={tag ?? undefined}>
                  <Ring value={p.accuracy} tone={tone} />
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div className={styles.phaseName}>
                      <strong style={{ textTransform: "capitalize" }}>{phase(p.phase)}</strong>
                      {tag && (
                        <span className={styles.badge}>
                          {tag === "weakest" ? (
                            <IconArrowDownRight size={12} stroke={2.5} />
                          ) : (
                            <IconTrophy size={12} stroke={2.2} />
                          )}
                          {t("Weak.Tag." + tag)}
                        </span>
                      )}
                    </div>
                    <small style={{ color: "var(--cb-text-secondary)" }}>
                      {t("Weak.PhaseGames", { n: p.games })}
                    </small>
                    {delta !== null && (
                      <small
                        style={{
                          color:
                            Math.abs(delta) < 2
                              ? "var(--cb-text-muted)"
                              : delta > 0
                                ? "var(--cb-success)"
                                : "var(--cb-error)",
                        }}
                      >
                        {t("Weak.Delta", { delta: (delta > 0 ? "+" : "") + fixed(delta) })}
                      </small>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className={styles.kpis}>
            {kpis.map(({ key, label, hint }, i) => {
              const value = profile[key];
              const change = value === null ? null : trend(profile, before, key);
              const s = statuses[i];
              return (
                <div key={key} className={styles.kpi} data-status={s ?? undefined}>
                  <div className={styles.kpiTop}>
                    <span>
                      {label}
                      {hint && (
                        <Tooltip multiline w={260} label={hint}>
                          <IconInfoCircle
                            size={13}
                            tabIndex={0}
                            style={{ marginLeft: 4, verticalAlign: -2 }}
                          />
                        </Tooltip>
                      )}
                    </span>
                    {s && (
                      <span className={styles.badge}>
                        <i />
                        {t("Weak.Status." + s)}
                      </span>
                    )}
                  </div>
                  <div className={styles.kpiValue}>
                    {value === null ? "—" : format(key, value)}
                    {change && (
                      <Trend direction={change.direction} before={format(key, change.before)} />
                    )}
                  </div>
                  {key === "lowRate" && profile.otherRate != null && (
                    <small>{t("Weak.LowClockOther", { rate: percent(profile.otherRate) })}</small>
                  )}
                </div>
              );
            })}
            {analyzed >= MIN_ANALYZED && (
              <div className={`${styles.kpi} ${styles.glance}`}>
                <div className={styles.kpiTop}>
                  <span>{t("Weak.Glance")}</span>
                </div>
                {(["fix", "watch", "good"] as const).map((s) => (
                  <div key={s} className={styles.kpiTop}>
                    <span>{t("Weak.Status." + s)}</span>
                    <b
                      style={{
                        fontSize: "1rem",
                        color:
                          s === "fix"
                            ? "var(--cb-error)"
                            : s === "watch"
                              ? "var(--cb-warning)"
                              : "var(--cb-success)",
                      }}
                    >
                      {glance(s)}
                    </b>
                  </div>
                ))}
              </div>
            )}
          </div>
          {themes.length > 0 && (
            <div className={styles.themes}>
              <div className={styles.header}>
                <strong>{t("Weak.ThemesTitle")}</strong>
                <div className={styles.key}>
                  <span>
                    <i style={{ background: "var(--cb-error)" }} />
                    {t("Weak.Allowed")}
                  </span>
                  <span>
                    <i style={{ background: "var(--cb-caramel)" }} />
                    {t("Weak.Missed")}
                  </span>
                </div>
              </div>
              <div className={styles.themeRows}>
                {themes.map((th) => {
                  const Glyph = THEME_ICONS[th.theme];
                  const old = before?.themes.find((b) => b.theme === th.theme);
                  return (
                    <div
                      key={th.theme}
                      style={
                        {
                          display: "contents",
                          "--tone": themeTone(th.theme),
                        } as React.CSSProperties
                      }
                    >
                      <div className={styles.themeIcon}>
                        <Glyph size={16} />
                      </div>
                      <span>{t("Weak.Theme." + th.theme)}</span>
                      <div className={styles.themeBar}>
                        <div style={{ width: (th.count / topTheme) * 100 + "%" }} />
                      </div>
                      <div className={styles.themeCount}>
                        <b>{th.count}</b> <span>· {percent(th.share)}</span>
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
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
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
    </div>
  );
}
