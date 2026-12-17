import { Pagination, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconChartBarPopular,
  IconCircleX,
  IconClockBolt,
  IconFlag,
  IconTrendingDown,
} from "@tabler/icons-react";
import cx from "clsx";
import { useAtom } from "jotai";
import type { CSSProperties, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useOpenAccountGame } from "@/utils/accounts/openGame";
import { flagged, mean, type TiltRow } from "@/utils/accounts/tilt";
import { tiltOverridesAtom } from "./StatsTilt";
import styles from "./TiltReview.module.css";

export type TiltState =
  | "unknown"
  | "normal"
  | "below"
  | "possible"
  | "likely"
  | "very"
  | "marked"
  | "cleared";
export const PAGE_SIZE = 8;

const tones: Record<TiltState, string> = {
  normal: "var(--cb-success)",
  below: "var(--cb-warning)",
  possible: "var(--cb-warning)",
  likely: "var(--mantine-color-orange-6)",
  very: "var(--cb-error)",
  marked: "var(--cb-caramel)",
  cleared: "var(--cb-text-secondary)",
  unknown: "var(--cb-text-muted)",
};
// States that tint the row and show their signals.
const HOT: TiltState[] = ["below", "possible", "likely", "very", "marked"];
const ICONS = {
  drop: IconTrendingDown,
  streak: IconCircleX,
  blunders: IconCircleX,
  acpl: IconCircleX,
  advantage: IconCircleX,
  fast: IconClockBolt,
  rush: IconClockBolt,
  restart: IconClockBolt,
  slide: IconChartBarPopular,
};

function letter(r: TiltRow) {
  return r.game.result === "Won" ? "W" : r.game.result === "Drawn" ? "D" : "L";
}

export function ReviewGames({
  rows,
  shown,
  filter,
  setFilter,
  page,
  pages,
  setPage,
  selected,
  selectedRow,
  labels,
  state,
}: {
  rows: TiltRow[];
  shown: TiltRow[];
  filter: string;
  setFilter: (filter: string) => void;
  page: number;
  pages: number;
  setPage: (page: number) => void;
  selected: string;
  selectedRow: RefObject<HTMLDivElement | null>;
  labels: Record<TiltState, string>;
  state: (r: TiltRow) => TiltState;
}) {
  const { t, i18n } = useTranslation();
  const [overrides, set] = useAtom(tiltOverridesAtom);
  const open = useOpenAccountGame();
  const visible = shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const average = mean(rows.flatMap((r) => (r.accuracy === null ? [] : [r.accuracy])));
  const time = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const day = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const at = (r: TiltRow) => (r.game.utc_time && Number.isFinite(r.game.at) ? r.game.at : null);
  const results = { W: t("Tilt.Win"), L: t("Tilt.Loss"), D: t("Tilt.Draw") };

  const filters = [
    ["all", t("Tilt.AllShort"), rows.length],
    ["flagged", t("Tilt.FlaggedShort"), rows.filter((r) => flagged(r, overrides)).length],
    ["marked", t("Tilt.Marked"), rows.filter((r) => state(r) === "marked").length],
  ] as const;

  // Summary of the games on this page, in the order they were played.
  const played = [...visible].reverse();
  const times = played.flatMap((r) => {
    const value = at(r);
    return value === null ? [] : [value];
  });
  const first = times.length ? Math.min(...times) : null;
  const last = times.length ? Math.max(...times) : null;
  const sameDay =
    first !== null &&
    last !== null &&
    new Date(first).toDateString() === new Date(last).toDateString();
  const span =
    first === null || last === null
      ? (played[0]?.game.date ?? "")
      : sameDay
        ? day.format(first)
        : day.format(first) + " – " + day.format(last);
  const tally = { W: 0, L: 0, D: 0 };
  for (const r of played) tally[letter(r)]++;
  const hotCount = played.filter((r) => HOT.includes(state(r))).length;

  const signal = (r: TiltRow, s: TiltRow["signals"][number]) => {
    const text = {
      drop: t("Tilt.DropShort", { points: ((r.baseline ?? 0) - (r.accuracy ?? 0)).toFixed(1) }),
      streak: t("Tilt.Streak", { n: r.streak }),
      blunders: t("Tilt.Blunders", { n: r.blunders }),
      acpl: t("Tilt.Acpl", { n: Math.round(r.cp ?? 0) }),
      fast: t("Tilt.Fast", { seconds: r.pace?.seconds.toFixed(1) }),
      rush: t("Tilt.Rush"),
      slide: t("Tilt.Slide"),
      restart: t("Tilt.Restart"),
      advantage: t("Tilt.Advantage"),
    };
    return text[s];
  };
  const status = (r: TiltRow) => {
    const s = state(r);
    if (s === "marked") return t("Tilt.MarkedTilt");
    if (s !== "unknown") return labels[s];
    return r.accuracy === null
      ? t("Tilt.NoReport")
      : r.moves < 10
        ? t("Tilt.Short")
        : t("Tilt.BaselineShort", { n: r.sample });
  };
  const openGame = (r: TiltRow) =>
    void open(r.game, 0).then((found) => {
      if (!found) notifications.show({ color: "red", message: t("Weak.NotFound") });
    });

  return (
    <section className={styles.panel}>
      <div className={styles.header}>
        <div>
          <h3>{t("Tilt.Review")}</h3>
          <p>{t("Tilt.ReviewHint")}</p>
        </div>
        <div role="group" aria-label={t("Tilt.Review")} className={styles.segment}>
          {filters.map(([value, label, n]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
              <span>{n}</span>
            </button>
          ))}
        </div>
      </div>
      {!filters.some(([value]) => value === filter) && (
        <div className={styles.active}>
          <span style={{ "--tone": tones[filter as TiltState] } as CSSProperties}>
            <i />
            {labels[filter as TiltState]}
          </span>
          <UnstyledButton onClick={() => setFilter("all")}>{t("Tilt.ClearFilter")}</UnstyledButton>
        </div>
      )}

      {played.length > 0 && (
        <div className={styles.session}>
          <div className={styles.sessionTitle}>
            <b>{span}</b>
            <small>
              {first !== null &&
                last !== null &&
                time.format(first) + " – " + time.format(last) + " · "}
              {t("Tilt.PageGames", { games: played.length })}
            </small>
          </div>
          <div className={styles.timeline} aria-label={t("Tilt.Order")}>
            <small>{t("Tilt.First")}</small>
            {played.map((r, i) => {
              const l = letter(r);
              const hot = HOT.includes(state(r));
              return (
                <span
                  key={r.key + i}
                  title={r.game.opponent + " · " + results[l] + (hot ? " · " + status(r) : "")}
                  data-result={l}
                  style={hot ? ({ "--ring": tones[state(r)] } as CSSProperties) : undefined}
                  data-hot={hot}
                >
                  {l}
                </span>
              );
            })}
            <small>{t("Tilt.Last")}</small>
          </div>
          <div className={styles.tally}>
            <span data-result="W">
              {tally.W} {t("Tilt.W")}
            </span>
            <span data-result="L">
              {tally.L} {t("Tilt.L")}
            </span>
            <span data-result="D">
              {tally.D} {t("Tilt.D")}
            </span>
            <i />
            <span className={styles.flaggedCount}>{t("Tilt.FlaggedCount", { n: hotCount })}</span>
          </div>
        </div>
      )}

      {visible.length > 0 && (
        <div className={cx(styles.grid, styles.columns)}>
          <span>{t("Tilt.ColResult")}</span>
          <span>{t("Tilt.ColOpponent")}</span>
          <span>{t("Tilt.ColAccuracy")}</span>
          <span>{t("Tilt.ColStatus")}</span>
          <span>{t("Tilt.ColFlag")}</span>
        </div>
      )}

      <div className={styles.rows}>
        {!visible.length && <div className={styles.empty}>{t("Common.NoResults")}</div>}
        {visible.map((r, i) => {
          const s = state(r);
          const hot = HOT.includes(s);
          const l = letter(r);
          const mode = overrides[r.key] === undefined ? "auto" : overrides[r.key] ? "yes" : "no";
          const reference = r.baseline ?? average;
          const when = at(r);
          return (
            <div
              key={r.key + i}
              ref={selected === r.key ? selectedRow : undefined}
              data-selected={selected === r.key}
              data-hot={hot}
              className={cx(styles.grid, styles.row)}
              style={{ "--tone": tones[s] } as CSSProperties}
            >
              <span className={styles.result} data-result={l} aria-label={results[l]}>
                {l}
              </span>
              <div className={styles.who}>
                <div>
                  <span
                    className={styles.side}
                    data-white={r.game.is_player_white}
                    title={
                      r.game.is_player_white
                        ? t("Home.Personal.AsWhite")
                        : t("Home.Personal.AsBlack")
                    }
                  />
                  <UnstyledButton
                    className={styles.name}
                    onClick={() => openGame(r)}
                    aria-label={t("Tilt.OpenGame", { name: r.game.opponent })}
                    title={t("Tilt.OpenGame", { name: r.game.opponent })}
                  >
                    {r.game.opponent}
                  </UnstyledButton>
                  <small>
                    {when === null ? r.game.date : time.format(when)} · {r.game.time_control}
                  </small>
                </div>
                <p>{r.game.opening ?? t("Common.Unknown")}</p>
              </div>
              <div className={styles.accuracy}>
                <b data-empty={r.accuracy === null}>
                  {r.accuracy === null ? "—" : r.accuracy.toFixed(1) + "%"}
                </b>
                <div
                  className={styles.bar}
                  data-kind={
                    r.accuracy === null
                      ? "none"
                      : hot
                        ? s === "below"
                          ? "warn"
                          : s === "marked"
                            ? "marked"
                            : "bad"
                        : s === "normal" || s === "cleared"
                          ? "good"
                          : "none"
                  }
                >
                  <div style={{ width: (r.accuracy ?? 0) + "%" }} />
                  {r.accuracy !== null && reference !== null && (
                    <span
                      style={{ left: reference + "%" }}
                      title={t("Tilt.Average", { n: reference.toFixed(1) })}
                    />
                  )}
                </div>
              </div>
              <div>
                <span className={styles.pill} data-kind={s}>
                  {s === "marked" ? <IconFlag size={12} stroke={2.4} /> : <i />}
                  {status(r)}
                </span>
              </div>
              <div
                role="group"
                aria-label={t("Tilt.Override", { name: r.game.opponent })}
                className={cx(styles.segment, styles.flag)}
              >
                {(
                  [
                    ["auto", t("Tilt.AutoShort")],
                    ["yes", t("Tilt.TiltShort")],
                    ["no", t("Tilt.Clear")],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={mode === value}
                    data-value={value}
                    onClick={() =>
                      set((prev) => {
                        const next = { ...prev };
                        if (value === "auto") delete next[r.key];
                        else next[r.key] = value === "yes";
                        return next;
                      })
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
              {hot && r.signals.length > 0 && (
                <div className={styles.signals}>
                  {r.signals.map((g) => {
                    const Icon = ICONS[g];
                    return (
                      <span key={g} data-kind={g === "drop" ? "down" : "warn"}>
                        <Icon size={13} stroke={2.2} />
                        <b>{signal(r, g)}</b>
                        {g === "drop" && <small>{t("Tilt.VsAverage")}</small>}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {shown.length > 0 && (
        <div className={styles.footer}>
          <small>
            {t("Tilt.Showing", {
              from: (page - 1) * PAGE_SIZE + 1,
              to: Math.min(shown.length, page * PAGE_SIZE),
              total: shown.length,
            })}
          </small>
          {pages > 1 && (
            <Pagination
              size="sm"
              radius="xl"
              total={pages}
              value={page}
              onChange={setPage}
              siblings={1}
            />
          )}
        </div>
      )}
    </section>
  );
}
