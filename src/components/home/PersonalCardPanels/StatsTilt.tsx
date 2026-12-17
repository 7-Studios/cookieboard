import {
  Badge,
  Button,
  Group,
  Pagination,
  Paper,
  Select,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { IconActivityHeartbeat, IconInfoCircle, IconArrowRight } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { atomWithStorage } from "jotai/utils";
import { useAtom } from "jotai";
import { flagged, mean, type Overrides, type TiltRow } from "@/utils/accounts/tilt";
import { percent, record } from "@/utils/accounts/stats";
import { Heading } from "./StatsHeading";
import css from "../AccountStats.module.css";
import styles from "./StatsTilt.module.css";

export const tiltOverridesAtom = atomWithStorage<Overrides>("tilt-overrides-v1", {}, undefined, {
  getOnInit: true,
});
const colors = {
  unknown: "gray",
  normal: "teal",
  below: "yellow",
  possible: "orange",
  likely: "red",
  very: "red.8",
  marked: "grape",
  cleared: "blue",
};
const shade = (color: string) => (color.includes(".") ? color.replace(".", "-") : color + "-5");
function metrics(rows: TiltRow[]) {
  const avg = (key: "accuracy" | "rating") =>
    mean(rows.flatMap((r) => (r[key] === null ? [] : [r[key]])));
  const rating = avg("rating"),
    accuracy = avg("accuracy");
  return [
    rows.length,
    rows.length ? percent(record(rows.map((r) => r.game)).rate) : "—",
    accuracy === null ? "—" : accuracy.toFixed(1) + "%",
    rating === null ? "—" : Math.round(rating),
  ];
}

export function StatsTilt({ rows }: { rows: TiltRow[] }) {
  const { t, i18n } = useTranslation();
  const [overrides, set] = useAtom(tiltOverridesAtom);
  const [filter, setFilter] = useState("all");
  const [selected, select] = useState("");
  const selectedRow = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(1);
  const labels = {
    unknown: t("Tilt.Unknown"),
    normal: t("Tilt.Normal"),
    below: t("Tilt.Below"),
    possible: t("Tilt.Possible"),
    likely: t("Tilt.Likely"),
    very: t("Tilt.VeryLikely"),
    marked: t("Tilt.Marked"),
    cleared: t("Tilt.Cleared"),
  };
  const state = (r: TiltRow) =>
    overrides[r.key] === undefined ? r.level : overrides[r.key] ? "marked" : "cleared";
  const clean = rows.filter((r) => !flagged(r, overrides));
  const assessed = rows.filter((r) => r.level !== "unknown").length;
  const allStats = metrics(rows),
    cleanStats = metrics(clean);
  const shown = rows
    .filter(
      (r) =>
        filter === "all" || (filter === "flagged" ? flagged(r, overrides) : state(r) === filter),
    )
    .reverse();
  const pages = Math.max(1, Math.ceil(shown.length / 8));
  const current = Math.min(pages, page);
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const reasons = (r: TiltRow) => {
    const text = {
      drop: t("Tilt.Drop", { points: ((r.baseline ?? 0) - (r.accuracy ?? 0)).toFixed(1) }),
      streak: t("Tilt.Streak", { n: r.streak }),
      blunders: t("Tilt.Blunders", { n: r.blunders }),
      acpl: t("Tilt.Acpl", { n: Math.round(r.cp ?? 0) }),
      fast: t("Tilt.Fast", { seconds: r.pace?.seconds.toFixed(1) }),
      rush: t("Tilt.Rush"),
      slide: t("Tilt.Slide"),
      restart: t("Tilt.Restart"),
      advantage: t("Tilt.Advantage"),
    };
    if (r.level === "unknown")
      return r.accuracy === null
        ? t("Tilt.NoReport")
        : r.moves < 10
          ? t("Tilt.Short")
          : t("Tilt.Baseline", { n: r.sample });
    return r.signals.map((s) => text[s]).join(" · ") || t("Tilt.Steady");
  };
  return (
    <Stack gap="md">
      <Paper withBorder className={css.card}>
        <Heading
          icon={<IconActivityHeartbeat />}
          extra={
            <Tooltip multiline w={300} label={t("Tilt.Method")}>
              <IconInfoCircle size={18} tabIndex={0} />
            </Tooltip>
          }
        >
          {t("Tilt.Title")}
        </Heading>
        <div className={styles.summary}>
          <div>
            <strong>{rows.length - clean.length}</strong>{" "}
            <span>{t("Tilt.Of", { n: rows.length })}</span>
          </div>
          <small>{t("Tilt.Coverage", { n: assessed, total: rows.length })}</small>
        </div>
        <div className={styles.strip}>
          {rows.slice(-50).map((r, i) => (
            <Tooltip key={r.key + i} label={r.game.opponent + " · " + labels[state(r)]}>
              <button
                type="button"
                aria-label={r.game.opponent + " · " + labels[state(r)]}
                style={{ backgroundColor: "var(--mantine-color-" + shade(colors[state(r)]) + ")" }}
                onClick={() => {
                  setFilter("all");
                  select(r.key);
                  requestAnimationFrame(() =>
                    selectedRow.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
                  );
                  setPage(1 + Math.floor((Math.min(rows.length, 50) - 1 - i) / 8));
                }}
              />
            </Tooltip>
          ))}
        </div>
        <Group justify="space-between">
          <small>{t("Tilt.Latest", { n: Math.min(rows.length, 50) })}</small>
          <small>{t("Tilt.Newest")} →</small>
        </Group>
        <Group gap="xs">
          {(
            [
              "normal",
              "below",
              "possible",
              "likely",
              "very",
              "unknown",
              "marked",
              "cleared",
            ] as const
          ).map((level) => {
            const n = rows.filter((r) => state(r) === level).length;
            return (
              n > 0 && (
                <Button
                  variant={filter === level ? "filled" : "light"}
                  key={level}
                  color={colors[level]}
                  size="compact-xs"
                  radius="md"
                  onClick={() => {
                    setFilter(filter === level ? "all" : level);
                    setPage(1);
                  }}
                >
                  {labels[level]} · {n}
                </Button>
              )
            );
          })}
        </Group>
        <Text size="xs" c="dimmed">
          {t("Tilt.Disclaimer")}
        </Text>
      </Paper>
      <Paper withBorder className={css.card}>
        <Heading icon={<IconArrowRight />}>{t("Tilt.Compare")}</Heading>
        <div className={styles.comparison}>
          <small />
          {[t("Common.Games"), t("Tilt.WinRate"), t("Stats.Accuracy"), t("Tilt.Rating")].map(
            (label) => (
              <small key={label}>{label}</small>
            ),
          )}
          <span>{t("Tilt.All")}</span>
          {allStats.map((value, i) => (
            <b key={i}>{value}</b>
          ))}
          <span>{t("Tilt.Without")}</span>
          {cleanStats.map((value, i) => (
            <b key={i}>{value}</b>
          ))}
        </div>
        <small>{t("Tilt.Sample")}</small>
      </Paper>
      <Paper withBorder className={css.card}>
        <Group justify="space-between">
          <Text fw={600}>{t("Tilt.Review")}</Text>
          <Select
            size="xs"
            w={185}
            aria-label={t("Tilt.Review")}
            value={filter}
            allowDeselect={false}
            onChange={(v) => {
              setFilter(v ?? "all");
              setPage(1);
            }}
            data={Object.entries({ all: t("Tilt.All"), flagged: t("Tilt.Flagged"), ...labels }).map(
              ([value, label]) => ({ value, label }),
            )}
          />
        </Group>
        {!shown.length && <small>{t("Common.NoResults")}</small>}
        {shown.slice((current - 1) * 8, current * 8).map((r, i) => (
          <div
            key={r.key + i}
            ref={selected === r.key ? selectedRow : undefined}
            data-selected={selected === r.key}
            className={styles.row}
          >
            <div>
              <Group gap="xs">
                <Badge
                  color={colors[state(r)]}
                  variant={state(r) === "very" ? "filled" : "light"}
                  radius="sm"
                >
                  {labels[state(r)]}
                </Badge>
                <b>
                  {r.game.is_player_white ? "♔" : "♚"} {r.game.opponent}
                </b>
                <small>
                  {r.game.result === "Drawn"
                    ? "½–½"
                    : (r.game.result === "Won") === r.game.is_player_white
                      ? "1–0"
                      : "0–1"}
                </small>
                <small>
                  {r.game.utc_time && Number.isFinite(r.game.at)
                    ? date.format(r.game.at)
                    : r.game.date}{" "}
                  · {r.game.time_control}
                </small>
              </Group>
              <Text size="sm" mt={5}>
                {reasons(r)}
              </Text>
              <small>
                {r.game.site} · {r.game.opening ?? t("Common.Unknown")}
                {r.accuracy !== null && " · " + r.accuracy.toFixed(1) + "%"}
              </small>
            </div>
            <Select
              w={144}
              size="xs"
              aria-label={t("Tilt.Override", { name: r.game.opponent })}
              value={overrides[r.key] === undefined ? "auto" : overrides[r.key] ? "yes" : "no"}
              allowDeselect={false}
              data={[
                { value: "auto", label: t("Tilt.Auto") },
                { value: "yes", label: t("Tilt.Mark") },
                { value: "no", label: t("Tilt.Clear") },
              ]}
              onChange={(v) =>
                set((prev) => {
                  const next = { ...prev };
                  if (v === "auto") delete next[r.key];
                  else next[r.key] = v === "yes";
                  return next;
                })
              }
            />
          </div>
        ))}
        {pages > 1 && (
          <Pagination
            size="sm"
            total={pages}
            value={current}
            onChange={setPage}
            mx="auto"
            siblings={1}
          />
        )}
      </Paper>
    </Stack>
  );
}
