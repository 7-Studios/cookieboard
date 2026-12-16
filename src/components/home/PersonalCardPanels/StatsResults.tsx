import { useTranslation } from "react-i18next";
import css from "../AccountStats.module.css";
import type { Game } from "@/utils/accounts/stats";
import { Heading } from "./StatsHeading";
import { useMemo, useState } from "react";
import { Button, Group, Pagination, Paper, Text, TextInput } from "@mantine/core";
import { IconArrowRight, IconClock, IconBook, IconTrophy, IconSearch } from "@tabler/icons-react";
import { groups, record, percent } from "@/utils/accounts/stats";
import ResultsChart from "./ResultsChart";
export function Results({ games }: { games: Game[] }) {
  const { t } = useTranslation();
  const r = record(games);
  return (
    <Paper withBorder className={css.card}>
      <Heading
        icon={<IconTrophy />}
        extra={
          <span className={css.meta}>
            {t("Stats.Local")} · {r.total}
          </span>
        }
      >
        {t("Board.Practice.Build.Results")}
      </Heading>
      <div className={css.results}>
        <div
          className={css.ring}
          style={{
            background: `conic-gradient(var(--win) 0 ${r.rate * 100}%, var(--draw) 0 ${((r.won + r.draw) * 100) / r.total}%, var(--loss) 0)`,
          }}
        >
          <div>
            <strong>{percent(r.rate)}</strong>
            <small>{t("Stats.WinRate")}</small>
          </div>
        </div>
        <div className={css.legend}>
          {[t("Home.Personal.Wins"), t("Home.Personal.Draws"), t("Home.Personal.Losses")].map(
            (label, i) => {
              const count = [r.won, r.draw, r.lost][i];
              return (
                <div key={label}>
                  <i style={{ background: ["var(--win)", "var(--draw)", "var(--loss)"][i] }} />
                  {label}
                  <b>{count}</b>
                  <small>{percent(count / r.total)}</small>
                </div>
              );
            },
          )}
        </div>
      </div>
      <div className={css.split}>
        {[true, false].map((white) => {
          const side = record(games.filter((g) => g.is_player_white === white));
          return (
            <div key={String(white)}>
              <Group justify="space-between" gap={4}>
                <small>
                  {white ? t("Home.Personal.AsWhite") : t("Home.Personal.AsBlack")} · {side.total}
                </small>
                <b>{side.total ? percent(side.rate) : "—"}</b>
              </Group>
              <ResultsChart {...side} size="6px" />
            </div>
          );
        })}
      </div>
    </Paper>
  );
}

export function Ranking({
  games,
  detail,
  onMore,
}: {
  games: Game[];
  detail: boolean;
  onMore: () => void;
}) {
  const { t } = useTranslation();
  const [variants, setVariants] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const rows = useMemo(
    () =>
      groups(
        games,
        (g) => (variants ? g.opening : g.opening?.split(":")[0]) || t("Common.Unknown"),
      ),
    [games, variants, t],
  );
  const matches = rows.filter((row) =>
    row.name.toLowerCase().includes(search.toLowerCase().trim()),
  );
  const pages = Math.max(1, Math.ceil(matches.length / 12));
  const current = Math.min(page, pages);
  const start = detail ? (current - 1) * 12 : 0;
  return (
    <Paper withBorder className={css.card}>
      <Heading
        icon={<IconBook />}
        extra={
          detail ? (
            <Group gap="xs">
              <TextInput
                size="xs"
                leftSection={<IconSearch size={15} />}
                placeholder={t("Common.Search")}
                aria-label={t("Common.Search")}
                value={search}
                onChange={(e) => {
                  setSearch(e.currentTarget.value);
                  setPage(1);
                }}
              />
              <Button
                size="xs"
                variant={variants ? "filled" : "light"}
                aria-pressed={variants}
                onClick={() => {
                  setVariants(!variants);
                  setPage(1);
                }}
              >
                {t("Board.Practice.Variations")}
              </Button>
            </Group>
          ) : (
            <Button
              size="compact-sm"
              variant="subtle"
              rightSection={<IconArrowRight size={16} />}
              onClick={onMore}
            >
              {t("Home.Personal.Openings")} · {rows.length}
            </Button>
          )
        }
      >
        {t("Stats.MostPlayed")}
      </Heading>
      <ResultsTable
        label={t("Board.Analysis.Opening")}
        rows={matches.slice(start, start + (detail ? 12 : 5))}
      />
      {!matches.length && <Text c="dimmed">{t("Common.NoResults")}</Text>}
      {detail && pages > 1 && (
        <Pagination size="sm" total={pages} value={current} onChange={setPage} />
      )}
    </Paper>
  );
}

function ResultsTable({ label, rows }: { label: string; rows: ReturnType<typeof groups> }) {
  const { t } = useTranslation();
  return (
    <div className={css.tableWrap}>
      <table className={css.table}>
        <thead>
          <tr>
            {[
              label,
              t("Common.Games"),
              t("Home.Personal.Wins"),
              t("Home.Personal.Draws"),
              t("Home.Personal.Losses"),
              t("Board.Practice.Build.Results"),
              t("Stats.WinRate"),
            ].map((s) => (
              <th key={s}>{s}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td>{r.total}</td>
              <td>{r.won}</td>
              <td>{r.draw}</td>
              <td>{r.lost}</td>
              <td>
                <ResultsChart {...r} size="8px" />
              </td>
              <td>
                <b>{percent(r.rate)}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TimeControls({ games }: { games: Game[] }) {
  const { t } = useTranslation();
  const controls = useMemo(
    () =>
      groups(games, (g) => {
        const match = /^(\d+)(?:\+(\d+))?$/.exec(g.time_control);
        if (!match) return g.time_control || t("Common.Unknown");
        const seconds = Number(match[1]);
        const base =
          seconds % 60 === 0
            ? String(seconds / 60)
            : Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
        return base + " + " + (match[2] ?? "0");
      }),
    [games, t],
  );
  return (
    <Paper withBorder className={css.card}>
      <Heading icon={<IconClock />}>{t("Board.Database.TimeControl")}</Heading>
      <ResultsTable label={t("Board.Database.TimeControl")} rows={controls} />
    </Paper>
  );
}
