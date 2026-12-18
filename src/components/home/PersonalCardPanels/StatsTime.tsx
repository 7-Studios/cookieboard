import { IconClockHour4 } from "@tabler/icons-react";
import type { CSSProperties } from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CLASSIFICATION_COLORS } from "@/components/icons/classification/glyphs";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import type { Accuracy } from "@/utils/accounts/accuracy";
import { TIME_BUCKETS, timeQuality } from "@/utils/accounts/moveTime";
import { groups, percent, type Game } from "@/utils/accounts/stats";
import { CLASSIFICATIONS } from "@/utils/classification/types";
import styles from "./StatsTime.module.css";

/** Fewer timed moves than this per category and the average is shown dimmed. */
const FEW = 5;

export function StatsTime({
  games,
  scores,
  speedLabel,
}: {
  games: Game[];
  scores: Map<string, Accuracy>;
  speedLabel: (speed: string) => string;
}) {
  const { t, i18n } = useTranslation();
  // Averages only make sense within one time control category.
  const speeds = useMemo(
    () =>
      groups(
        games.filter((g) => g.speed !== "unknown" && g.speed !== "correspondence"),
        (g) => g.speed,
      ),
    [games],
  );
  const [picked, pick] = useState("");
  const speed = speeds.find((s) => s.name === picked) ?? speeds[0];
  const stats = useMemo(() => (speed ? timeQuality(speed.games, scores) : null), [speed, scores]);
  const number = new Intl.NumberFormat(i18n.resolvedLanguage, { maximumFractionDigits: 1 });
  const seconds = (s: number | null) =>
    s === null ? "—" : t("Time.Seconds", { n: number.format(s) });

  const head = (
    <div className={styles.header}>
      <div className={styles.title}>
        <span className={styles.emblem}>
          <IconClockHour4 size={20} />
        </span>
        <div>
          <h3>{t("Time.Title")}</h3>
          <p>{t("Time.Sub")}</p>
        </div>
      </div>
      {speeds.length > 1 && (
        <div role="group" aria-label={t("Board.Database.TimeControl")} className={styles.segment}>
          {speeds.map((s) => (
            <button
              key={s.name}
              type="button"
              aria-pressed={s === speed}
              onClick={() => pick(s.name)}
            >
              {speedLabel(s.name)}
              <span>{s.total}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
  if (!stats || !stats.timed)
    return (
      <section className={styles.panel}>
        {head}
        <div className={styles.empty}>
          {stats?.games ? t("Time.NoClocks") : t("Time.NoReports")}
        </div>
      </section>
    );

  const rows = CLASSIFICATIONS.filter((c) => stats.classes[c].count > 0);
  const slowest = Math.max(...rows.map((c) => stats.classes[c].average ?? 0), 1);
  const total = rows.reduce((n, c) => n + stats.classes[c].count, 0);
  const strong = ["brilliant", "great", "best"] as const;
  const errors = ["mistake", "miss", "blunder"] as const;
  const mean = (kinds: readonly (typeof CLASSIFICATIONS)[number][]) => {
    let sum = 0,
      n = 0;
    for (const k of kinds) {
      const c = stats.classes[k];
      if (c.average === null) continue;
      // Weighted by the number of moves in each category.
      sum += c.average * c.count;
      n += c.count;
    }
    return n ? sum / n : null;
  };
  const strongTime = mean(strong);
  const errorTime = mean(errors);
  const worstBucket = stats.buckets
    .filter((b) => b.moves >= 20 && b.errorRate !== null)
    .reduce<(typeof stats.buckets)[number] | null>(
      (a, b) => (!a || b.errorRate! > a.errorRate! ? b : a),
      null,
    );
  const bucketLabel = (i: number) => {
    const upTo = TIME_BUCKETS[i];
    const from = i ? TIME_BUCKETS[i - 1] : 0;
    return upTo === Infinity
      ? t("Time.Over", { n: from })
      : from
        ? t("Time.Range", { from, to: upTo })
        : t("Time.Under", { n: upTo });
  };
  const peakError = Math.max(...stats.buckets.map((b) => b.errorRate ?? 0), 0.01);

  let insight: string | null = null;
  if (strongTime !== null && errorTime !== null && strongTime > 0) {
    const ratio = errorTime / strongTime;
    insight =
      ratio < 0.8
        ? t("Time.InsightFaster", { error: seconds(errorTime), strong: seconds(strongTime) })
        : ratio > 1.25
          ? t("Time.InsightSlower", { error: seconds(errorTime), strong: seconds(strongTime) })
          : t("Time.InsightSame", { error: seconds(errorTime), strong: seconds(strongTime) });
  }

  return (
    <section className={styles.panel}>
      {head}
      <div className={styles.kpis}>
        <div>
          <small>{t("Time.Average")}</small>
          <b>{seconds(stats.average)}</b>
          <span>{t("Time.Moves", { n: stats.timed, games: stats.games })}</span>
        </div>
        <div style={{ "--tone": CLASSIFICATION_COLORS.best } as CSSProperties}>
          <small>{t("Time.OnStrong")}</small>
          <b>{seconds(strongTime)}</b>
          <span>{t("Time.StrongHint")}</span>
        </div>
        <div style={{ "--tone": CLASSIFICATION_COLORS.blunder } as CSSProperties}>
          <small>{t("Time.OnErrors")}</small>
          <b>{seconds(errorTime)}</b>
          <span>{t("Time.ErrorsHint")}</span>
        </div>
        <div style={{ "--tone": "var(--cb-warning)" } as CSSProperties}>
          <small>{t("Time.LowClock")}</small>
          <b>{stats.lowClock === null ? "—" : percent(stats.lowClock)}</b>
          <span>{t("Time.LowClockHint")}</span>
        </div>
      </div>
      {insight && <p className={styles.insight}>{insight}</p>}

      <div className={styles.columns}>
        <div className={styles.card}>
          <h4>{t("Time.ByQuality")}</h4>
          <div className={styles.table}>
            <span />
            <small>{t("Time.Share")}</small>
            <small>{t("Time.Avg")}</small>
            <small>{t("Time.Median")}</small>
            {rows.map((c) => {
              const row = stats.classes[c];
              return (
                <div
                  key={c}
                  className={styles.row}
                  data-few={row.count < FEW}
                  style={{ "--tone": CLASSIFICATION_COLORS[c] } as CSSProperties}
                >
                  <div className={styles.kind}>
                    <ClassificationIcon classification={c} size={18} />
                    <span>{t(`Classification.${c}`)}</span>
                    <small>{row.count}</small>
                  </div>
                  <span className={styles.share}>{percent(row.count / total)}</span>
                  <div className={styles.time}>
                    <b>{seconds(row.average)}</b>
                    <i style={{ width: ((row.average ?? 0) / slowest) * 100 + "%" }} />
                  </div>
                  <span className={styles.median}>{seconds(row.median)}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className={styles.card}>
          <h4>{t("Time.ByThink")}</h4>
          <p className={styles.hint}>{t("Time.ByThinkHint")}</p>
          <div className={styles.buckets}>
            {stats.buckets.map((b, i) => (
              <div
                key={b.upTo}
                className={styles.bucket}
                data-worst={b === worstBucket}
                data-few={b.moves < 20}
              >
                <span className={styles.bucketLabel}>{bucketLabel(i)}</span>
                <div className={styles.bucketBar}>
                  <i style={{ width: ((b.errorRate ?? 0) / peakError) * 100 + "%" }} />
                </div>
                <b>{b.errorRate === null ? "—" : percent(b.errorRate)}</b>
                <small>
                  {t("Time.BucketMoves", { n: b.moves })}
                  {b.strongRate !== null &&
                    " · " + t("Time.BucketStrong", { n: percent(b.strongRate) })}
                </small>
              </div>
            ))}
          </div>
          {worstBucket && (
            <p className={styles.hint}>
              {t("Time.WorstBucket", { range: bucketLabel(stats.buckets.indexOf(worstBucket)) })}
            </p>
          )}
        </div>
      </div>
      <small className={styles.foot}>{t("Time.Method")}</small>
    </section>
  );
}
