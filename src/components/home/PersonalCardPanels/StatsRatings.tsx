import { useTranslation } from "react-i18next";
import css from "../AccountStats.module.css";
import type { Game } from "@/utils/accounts/stats";
import { Heading } from "./StatsHeading";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { tooltipContentStyle } from "./RatingsPanel.styles";

import { useId, useMemo } from "react";
import { Paper, Text, Tooltip } from "@mantine/core";
import { IconChartAreaLine, IconTrophy, IconChessKing, IconInfoCircle } from "@tabler/icons-react";
import { ratingForecast, ratingHistory, performanceRating } from "@/utils/accounts/stats";
const signed = (v: number | null) => (v === null ? "—" : v > 0 ? "+" + v : String(v));
export function Ratings({ games, source }: { games: Game[]; source: string }) {
  const { t, i18n } = useTranslation();
  const id = useId().replaceAll(":", "");
  const { history, last, peak, delta, slope, sample } = useMemo(
    () => ratingHistory(games),
    [games],
  );
  const forecast = ratingForecast(history);
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    day: "numeric",
    month: "short",
    year: "2-digit",
  });
  const tick = { fontSize: 11, fill: "var(--mantine-color-dimmed)" };
  return (
    <Paper withBorder className={css.card}>
      <Heading icon={<IconChartAreaLine />} extra={<small>{source}</small>}>
        {t("Home.Personal.RatingHistory")}
      </Heading>
      {last === undefined ? (
        <Text c="dimmed" size="sm">
          {t("Home.Personal.NoRatings")}
        </Text>
      ) : (
        <>
          <div className={css.metrics}>
            {[
              [t("Home.Personal.Latest"), last],
              [t("Home.Personal.Highest"), peak],
              [t("Home.Personal.Change"), signed(delta)],
              [t("Stats.Trend"), signed(slope)],
            ].map(([label, value], index) => (
              <div key={label}>
                <small>
                  {label}
                  {index === 3 && (
                    <Tooltip multiline w={230} label={t("Stats.TrendHint", { games: sample })}>
                      <IconInfoCircle size={14} tabIndex={0} />
                    </Tooltip>
                  )}
                </small>
                <strong
                  className={
                    index < 2
                      ? undefined
                      : (index === 2 ? delta : slope) === null
                        ? undefined
                        : Number(value) > 0
                          ? css.positive
                          : Number(value) < 0
                            ? css.negative
                            : undefined
                  }
                >
                  {value}
                </strong>
              </div>
            ))}
          </div>
          <ResponsiveContainer width="100%" height={148}>
            <AreaChart data={history} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.36} />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="var(--mantine-color-default-border)"
                strokeDasharray="3 4"
              />
              <XAxis
                dataKey="at"
                tickFormatter={(n) => date.format(n)}
                minTickGap={42}
                tick={tick}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                width={40}
                tick={tick}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
                domain={["dataMin - 10", "dataMax + 10"]}
              />
              <ChartTooltip
                contentStyle={tooltipContentStyle}
                labelFormatter={(v) => new Date(Number(v)).toLocaleString(i18n.resolvedLanguage)}
              />
              <Area
                dataKey="rating"
                name={t("Home.Personal.Rating")}
                stroke="var(--accent)"
                strokeWidth={2}
                fill={`url(#${id})`}
                dot={history.length === 1}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
          <section className={css.forecast}>
            <Heading
              icon={<IconChartAreaLine />}
              extra={
                <Tooltip multiline w={285} label={t("Stats.ForecastHint")}>
                  <IconInfoCircle size={16} tabIndex={0} />
                </Tooltip>
              }
            >
              {t("Stats.Forecast")}
            </Heading>
            {forecast ? (
              <>
                <div className={css.trio}>
                  {forecast.map(({ horizon, rating, change, low, high }) => (
                    <div key={horizon}>
                      <small>{t("Stats.AfterGames", { games: horizon })}</small>
                      <div>
                        <strong>{rating}</strong>{" "}
                        <span
                          className={
                            change > 0 ? css.positive : change < 0 ? css.negative : undefined
                          }
                        >
                          {signed(change)}
                        </span>
                      </div>
                      <small>
                        {low} – {high}
                      </small>
                    </div>
                  ))}
                </div>
                <small>{t("Stats.ForecastRange")}</small>
              </>
            ) : (
              <small>{t("Stats.ForecastMissing", { games: history.length })}</small>
            )}
          </section>
        </>
      )}
    </Paper>
  );
}

export function Performance({ games, side }: { games: Game[]; side: string }) {
  const { t } = useTranslation();
  return (
    <div className={css.trio}>
      {[t("Stats.Overall"), t("Home.Personal.AsWhite"), t("Home.Personal.AsBlack")].map(
        (label, i) => {
          if (side !== "all" && i !== (side === "white" ? 1 : 2)) return null;
          const subset = i === 0 ? games : games.filter((g) => g.is_player_white === (i === 1));
          const rating = performanceRating(subset);
          return (
            <Paper key={label} withBorder className={css.tile}>
              <span className={css.emblem}>
                {i === 0 ? (
                  <IconTrophy />
                ) : (
                  <IconChessKing
                    fill={i === 1 ? "white" : "#242429"}
                    color={i === 1 ? "#b6af9f" : "#aaa"}
                  />
                )}
              </span>
              <div>
                <small>{label}</small>
                <strong>{rating ?? "—"}</strong>
              </div>
              <small className={css.count}>
                {t("Home.Personal.GameCount", {
                  count: subset.length,
                  formattedCount: subset.length,
                })}
              </small>
            </Paper>
          );
        },
      )}
    </div>
  );
}
