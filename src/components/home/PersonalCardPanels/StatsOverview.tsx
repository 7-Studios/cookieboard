import { Button } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconBarbell, IconCircleCheck } from "@tabler/icons-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { type Accuracy, averageAccuracy } from "@/utils/accounts/accuracy";
import { useOpenAccountGame } from "@/utils/accounts/openGame";
import { type Game, percent, ratingDays, record } from "@/utils/accounts/stats";
import {
  type Example,
  MIN_ANALYZED,
  type TiltReason,
  weaknesses,
} from "@/utils/accounts/weaknesses";
import { findingIcon, useFindingText } from "./findings";
import css from "./StatsOverview.module.css";
import { StatsPractice } from "./StatsPractice";

/** Positions in one practice run, so it can be finished in a sitting. */
const PRACTICE_SIZE = 20;

/** The first page of Stats: what to train, then rating, results and accuracy. */
export function StatsOverview({
  games,
  pools,
  scores,
  context,
  onWeaknesses,
}: {
  games: Game[];
  /** Every rating of the player, with all its games. */
  pools: RatingPool[];
  scores: Map<string, Accuracy> | undefined;
  context: Map<Game, TiltReason>;
  onWeaknesses: () => void;
}) {
  const { t } = useTranslation();
  const report = useMemo(
    () => (scores ? weaknesses(games, scores, context) : null),
    [games, scores, context],
  );
  return (
    <>
      {report && <WhatToWorkOn report={report} onMore={onWeaknesses} />}
      <div className={css.grid}>
        <RatingCard pools={pools} />
        <ResultsCard games={games} />
        <section className={css.panel}>
          <h3>{t("Board.Analysis.Accuracy")}</h3>
          {report && scores && <AccuracyCard games={games} scores={scores} report={report} />}
        </section>
      </div>
    </>
  );
}

function WhatToWorkOn({
  report,
  onMore,
}: {
  report: ReturnType<typeof weaknesses>;
  onMore: () => void;
}) {
  const { t } = useTranslation();
  const { text, headline } = useFindingText();
  const [practice, setPractice] = useState<Example[] | null>(null);
  const open = useOpenAccountGame();
  const { findings, analyzed } = report;
  // Weak points with positions to train come first.
  const shown = [
    ...findings.filter((f) => f.pool.length > 0),
    ...findings.filter((f) => f.pool.length === 0),
  ].slice(0, 3);
  return (
    <section className={css.panel}>
      <div className={css.top}>
        <h3>{t("Stats.WorkOn")}</h3>
        <span className={css.sub}>{t("Stats.WorkOnSource")}</span>
        {findings.length > 0 && (
          <Button variant="subtle" size="compact-md" onClick={onMore}>
            {t("Stats.SeeAll")}
          </Button>
        )}
      </div>
      {analyzed < MIN_ANALYZED ? (
        <span className={css.sub}>{t("Stats.NeedAnalysis", { n: MIN_ANALYZED, analyzed })}</span>
      ) : shown.length === 0 ? (
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <IconCircleCheck size={18} color="var(--cb-success)" />
          {t("Weak.None")}
        </span>
      ) : (
        <div className={css.grid}>
          {shown.map((f, i) => {
            const Glyph = findingIcon(f);
            const pool = f.pool.slice(0, PRACTICE_SIZE);
            return (
              <article key={i} className={css.work}>
                <h4>
                  <Glyph size={19} />
                  {headline(f)[0]}
                </h4>
                <p>{text(f)}</p>
                {pool.length > 0 && (
                  <Button
                    variant="light"
                    leftSection={<IconBarbell size={17} />}
                    onClick={() => setPractice(pool)}
                  >
                    {pool.length === 1
                      ? t("Stats.TrainPosition")
                      : t("Stats.TrainPositions", { n: pool.length })}
                  </Button>
                )}
              </article>
            );
          })}
        </div>
      )}
      {practice && (
        <StatsPractice
          errors={practice}
          onClose={() => setPractice(null)}
          onOpen={(e) => {
            setPractice(null);
            void open(e.game, e.ply).then((found) => {
              if (!found) notifications.show({ color: "red", message: t("Weak.NotFound") });
            });
          }}
        />
      )}
    </section>
  );
}

/** Days in the rating chart. */
const DAYS = 14;

/** One rating: an account and a speed. Ratings of different speeds never mix. */
export interface RatingPool {
  name: string;
  label: string;
  games: Game[];
}

function RatingCard({ pools }: { pools: RatingPool[] }) {
  const { t, i18n } = useTranslation();
  const gradient = useId();
  const [now] = useState(() => Date.now());
  const [picked, setPicked] = useState("");
  const ratings = useMemo(
    () =>
      pools
        .map((p) => ({ ...p, ...ratingDays(p.games, now, DAYS) }))
        .filter((p) => p.last !== undefined),
    [pools, now],
  );
  // Starts on the speed played most in these days.
  const shown =
    ratings.find((r) => r.name === picked) ??
    ratings.reduce<(typeof ratings)[number] | null>(
      (best, r) => (!best || r.played > best.played ? r : best),
      null,
    );
  const date = (at: number) =>
    new Date(at).toLocaleDateString(i18n.language, { month: "short", day: "numeric" });
  const change = shown?.change ?? 0;
  return (
    <section className={css.panel}>
      <div className={css.top}>
        <h3>{t("Home.Personal.Rating")}</h3>
        <span className={css.sub}>{t("Stats.LastDays", { n: DAYS })}</span>
      </div>
      {!shown ? (
        <span className={css.sub}>{t("Home.Personal.NoRatings")}</span>
      ) : (
        <>
          {ratings.length > 1 && (
            <div className={css.speeds}>
              {ratings.map((r) => (
                <button
                  key={r.name}
                  type="button"
                  aria-pressed={r === shown}
                  onClick={() => setPicked(r.name)}
                >
                  <span>{r.label}</span>
                  <b>{r.last}</b>
                </button>
              ))}
            </div>
          )}
          <div className={css.value}>
            <strong>{shown.last}</strong>
            {shown.played === 0 ? (
              <span className={css.sub}>{t("Stats.NoRecentGames")}</span>
            ) : (
              <b
                style={{
                  color:
                    change > 0
                      ? "var(--cb-success)"
                      : change < 0
                        ? "var(--cb-error)"
                        : "var(--cb-text-secondary)",
                }}
              >
                {change === 0
                  ? t("Stats.NoChange", { n: DAYS })
                  : t("Stats.LastChange", {
                      change: change > 0 ? `+${change}` : `−${-change}`,
                      n: DAYS,
                    })}
              </b>
            )}
          </div>
          <div className={css.chart}>
            <ResponsiveContainer width="100%" height="100%" minHeight={170}>
              <AreaChart data={shown.points} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--cb-caramel)" stopOpacity={0.42} />
                    <stop offset="100%" stopColor="var(--cb-caramel)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--cb-divider)" />
                <XAxis
                  dataKey="at"
                  tickFormatter={date}
                  ticks={[0, 4, 9, 13].map((i) => shown.points[i].at)}
                  interval={0}
                  tick={{ fill: "var(--cb-text-secondary)", fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  padding={{ left: 14, right: 14 }}
                />
                <YAxis
                  width={36}
                  tickCount={4}
                  allowDecimals={false}
                  domain={[
                    (min: number) => Math.floor((min - 5) / 10) * 10,
                    (max: number) => Math.ceil((max + 5) / 10) * 10,
                  ]}
                  tick={{ fill: "var(--cb-text-secondary)", fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                />
                <ChartTooltip
                  cursor={{ stroke: "var(--cb-text-muted)", strokeDasharray: "3 4" }}
                  content={({ active, payload }) => {
                    const p = payload?.[0]?.payload as (typeof shown.points)[number] | undefined;
                    if (!active || !p) return null;
                    return (
                      <div className={css.tooltip}>
                        <b>{p.rating}</b>
                        <span>
                          {date(p.at)},{" "}
                          {p.games === 1
                            ? t("Games.OneGame")
                            : t("Games.GameCount", { n: p.games })}
                        </span>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="rating"
                  stroke="var(--cb-caramel)"
                  strokeWidth={3}
                  strokeLinecap="round"
                  fill={`url(#${gradient})`}
                  activeDot={{ r: 5, fill: "var(--cb-caramel)", stroke: "var(--cb-surface)" }}
                  isAnimationActive={false}
                />
                <ReferenceDot
                  x={shown.points[DAYS - 1].at}
                  y={shown.last}
                  r={6}
                  fill="var(--cb-caramel-light)"
                  stroke="var(--cb-surface)"
                  strokeWidth={3}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <span className={css.sub}>{t("Stats.HighestRating", { rating: shown.peak })}</span>
        </>
      )}
    </section>
  );
}

function ResultsCard({ games }: { games: Game[] }) {
  const { t } = useTranslation();
  const all = record(games);
  const parts = [
    { count: all.won, color: "var(--cb-success)", label: t("Stats.Won", { n: all.won }) },
    { count: all.draw, color: "var(--cb-text-muted)", label: t("Stats.Drawn", { n: all.draw }) },
    { count: all.lost, color: "var(--cb-error)", label: t("Stats.Lost", { n: all.lost }) },
  ];
  // A draw is worth half a point.
  const score = (white: boolean) => {
    const side = record(games.filter((g) => g.is_player_white === white));
    return side.total ? (side.won + side.draw / 2) / side.total : null;
  };
  const sides = [
    { label: t("Stats.ScoreWhite"), value: score(true) },
    { label: t("Stats.ScoreBlack"), value: score(false) },
  ];
  return (
    <section className={css.panel}>
      <h3>{t("Board.Practice.Build.Results")}</h3>
      <div className={css.value}>
        <strong>{Math.round(all.rate * 100)}%</strong>
        <span className={css.sub}>{t("Stats.WinsIn", { n: all.total })}</span>
      </div>
      <div>
        <div className={css.results}>
          {parts.map(
            (p) =>
              p.count > 0 && <div key={p.color} style={{ flex: p.count, background: p.color }} />,
          )}
        </div>
        <div className={css.between} style={{ marginTop: 8 }}>
          {parts.map((p) => (
            <span key={p.color} className={css.sub}>
              {p.label}
            </span>
          ))}
        </div>
      </div>
      <div className={css.rows}>
        {sides.map((s) => (
          <Bar
            key={s.label}
            label={s.label}
            percent={s.value === null ? null : s.value * 100}
            text={s.value === null ? "—" : percent(s.value)}
          />
        ))}
      </div>
    </section>
  );
}

function AccuracyCard({
  games,
  scores,
  report,
}: {
  games: Game[];
  scores: Map<string, Accuracy>;
  report: ReturnType<typeof weaknesses>;
}) {
  const { t } = useTranslation();
  const { phase } = useFindingText();
  const average = averageAccuracy(games, scores).average;
  const side = (white: boolean) =>
    averageAccuracy(
      games.filter((g) => g.is_player_white === white),
      scores,
    ).average;
  const bar = (label: ReactNode, value: number | null) => (
    <Bar
      key={String(label)}
      label={label}
      percent={value}
      text={value === null ? "—" : `${value.toFixed(1)}%`}
    />
  );
  return (
    <>
      <div className={css.value}>
        <strong>{average === null ? "—" : average.toFixed(1)}</strong>
        <span className={css.sub}>{t("Stats.AverageAccuracy")}</span>
      </div>
      <div className={css.rows}>
        {bar(t("Home.Personal.AsWhite"), side(true))}
        {bar(t("Home.Personal.AsBlack"), side(false))}
      </div>
      <div className={css.divider} />
      <div className={css.rows}>
        {report.profile.phases.map((p) => {
          const name = phase(p.phase);
          return bar(name.charAt(0).toUpperCase() + name.slice(1), p.accuracy);
        })}
      </div>
      <span className={css.sub}>{t("Stats.OnlyAnalyzed")}</span>
    </>
  );
}

function Bar({
  label,
  percent: value,
  text,
}: {
  label: ReactNode;
  percent: number | null;
  text: string;
}) {
  return (
    <div>
      <div className={css.between}>
        <span className={css.sub}>{label}</span>
        <b>{text}</b>
      </div>
      <div className={css.track}>
        <div style={{ width: `${value ?? 0}%` }} />
      </div>
    </div>
  );
}
