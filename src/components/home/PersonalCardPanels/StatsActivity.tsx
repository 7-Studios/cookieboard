import { useTranslation } from "react-i18next";
import css from "../AccountStats.module.css";
import type { Game } from "@/utils/accounts/stats";
import { Heading } from "./StatsHeading";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { tooltipContentStyle } from "./RatingsPanel.styles";
import { useMemo, useState } from "react";
import { Paper, SegmentedControl, Text, Tooltip } from "@mantine/core";
import { IconClock, IconChartAreaLine } from "@tabler/icons-react";

import { activity, percent } from "@/utils/accounts/stats";
const hour = (h: number) => String(h).padStart(2, "0") + ":00";
export function Activity({ games }: { games: Game[] }) {
  const { t, i18n } = useTranslation();
  const { cells, active, ranked, months } = useMemo(() => activity(games), [games]);
  const [mode, setMode] = useState("volume");
  const maximum = Math.max(1, ...cells.flat().map((c) => c.total));
  const weekday = new Intl.DateTimeFormat(i18n.resolvedLanguage, { weekday: "short" });
  const win = mode === "rate";
  const highlights = [active[0], active.at(-1), ranked[0], ranked.at(-1)].map((item, i) => {
    const list = i < 2 ? active : ranked;
    const key = i < 2 ? "total" : "rate";
    const ties = list.filter((row) => row[key] === item?.[key]);
    return { item: i % 2 === 1 && ties.length === list.length ? undefined : item, ties };
  });
  return (
    <>
      <Paper withBorder className={css.card}>
        <Heading
          icon={<IconClock />}
          extra={
            <SegmentedControl
              size="xs"
              value={mode}
              onChange={setMode}
              data={[
                { value: "volume", label: t("Common.Games") },
                { value: "rate", label: t("Stats.WinRate") },
              ]}
            />
          }
        >
          {t("Home.Personal.Activity")}{" "}
          <small>{Intl.DateTimeFormat().resolvedOptions().timeZone}</small>
        </Heading>
        {active.length === 0 ? (
          <Text c="dimmed">{t("Common.NoResults")}</Text>
        ) : (
          <>
            <div className={css.tableWrap}>
              <div className={css.heat}>
                {cells.map((row, d) => {
                  const day = weekday.format(new Date(2024, 0, d + 1));
                  return (
                    <div key={day}>
                      <small>{day}</small>
                      {row.map((cell, h) => {
                        const label = [
                          day,
                          hour(h),
                          t("Home.Personal.GameCount", {
                            count: cell.total,
                            formattedCount: cell.total,
                          }),
                          cell.total ? percent(cell.rate) : "—",
                        ].join(" · ");
                        const intensity = win ? cell.rate : cell.total / maximum;
                        return (
                          <Tooltip key={h} label={label} disabled={!cell.total}>
                            <span
                              aria-label={label}
                              role="img"
                              tabIndex={cell.total ? 0 : undefined}
                              style={
                                cell.total
                                  ? {
                                      background: `color-mix(in srgb, ${win ? "var(--win)" : "var(--accent)"} ${18 + 82 * intensity}%,var(--mantine-color-default-hover))`,
                                    }
                                  : undefined
                              }
                            />
                          </Tooltip>
                        );
                      })}
                    </div>
                  );
                })}
                <div>
                  <small />
                  {cells[0].map((_, h) => (
                    <small key={h}>{h % 3 === 0 ? hour(h).slice(0, 2) : ""}</small>
                  ))}
                </div>
              </div>
            </div>
            <div className={css.metrics}>
              {highlights.map(({ item: r, ties }, i) => (
                <div key={i}>
                  <small>
                    {
                      [t("Stats.Busiest"), t("Stats.Quietest"), t("Stats.Best"), t("Stats.Worst")][
                        i
                      ]
                    }
                  </small>
                  <strong>
                    {r ? hour(r.hour) : "—"}
                    {r && ties.length > 1 && (
                      <Tooltip
                        label={ties.map((row) => hour(row.hour)).join(", ")}
                        multiline
                        w={200}
                      >
                        <small tabIndex={0}> +{ties.length - 1}</small>
                      </Tooltip>
                    )}
                  </strong>
                  {r && (
                    <small>
                      {t("Home.Personal.GameCount", { count: r.total, formattedCount: r.total })} ·{" "}
                      {percent(r.rate)}
                    </small>
                  )}
                </div>
              ))}
            </div>
            <small>{t("Stats.HoursHint")}</small>
          </>
        )}
      </Paper>
      {months.length > 0 && (
        <Paper withBorder className={css.card}>
          <Heading icon={<IconChartAreaLine />}>{t("Home.Personal.GamesPerMonth")}</Heading>
          <ResponsiveContainer width="100%" height={155}>
            <BarChart data={months}>
              <XAxis dataKey="month" tick={{ fontSize: 11 }} minTickGap={20} />
              <YAxis allowDecimals={false} width={36} tick={{ fontSize: 11 }} />
              <ChartTooltip
                contentStyle={tooltipContentStyle}
                cursor={{ fill: "var(--mantine-color-default-hover)" }}
              />
              <Bar
                name={t("Common.Games")}
                dataKey="total"
                maxBarSize={48}
                radius={[5, 5, 0, 0]}
                fill="var(--accent)"
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </Paper>
      )}
    </>
  );
}
