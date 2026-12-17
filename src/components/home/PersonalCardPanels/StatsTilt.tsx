import { Button, Group, Paper, Stack, Text, Tooltip } from "@mantine/core";
import { IconActivityHeartbeat, IconInfoCircle, IconArrowRight } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { atomWithStorage } from "jotai/utils";
import { useAtomValue } from "jotai";
import { flagged, mean, type Overrides, type TiltRow } from "@/utils/accounts/tilt";
import { PAGE_SIZE, ReviewGames, type TiltState } from "./TiltReview";
import { percent, record } from "@/utils/accounts/stats";
import { Heading } from "./StatsHeading";
import css from "../AccountStats.module.css";
import styles from "./StatsTilt.module.css";

export const tiltOverridesAtom = atomWithStorage<Overrides>("tilt-overrides-v1", {}, undefined, {
  getOnInit: true,
});
export const colors = {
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
  const { t } = useTranslation();
  const overrides = useAtomValue(tiltOverridesAtom);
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
  const state = (r: TiltRow): TiltState =>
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
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const current = Math.min(pages, page);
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
                  setPage(1 + Math.floor((Math.min(rows.length, 50) - 1 - i) / PAGE_SIZE));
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
      <ReviewGames
        rows={rows}
        shown={shown}
        filter={filter}
        setFilter={(f) => {
          setFilter(f);
          setPage(1);
        }}
        page={current}
        pages={pages}
        setPage={setPage}
        selected={selected}
        selectedRow={selectedRow}
        labels={labels}
        state={state}
      />
    </Stack>
  );
}
