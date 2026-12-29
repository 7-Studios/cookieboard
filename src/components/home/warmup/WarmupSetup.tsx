import { Button, SegmentedControl } from "@mantine/core";
import {
  IconBolt,
  IconCheck,
  IconChessKnight,
  IconEye,
  IconFlame,
  IconPlayerPlayFilled,
  IconTarget,
} from "@tabler/icons-react";
import { atomWithStorage } from "jotai/utils";
import { useAtom } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DURATIONS,
  type Duration,
  ENOUGH_GAMES,
  type Stage,
  STAGES,
  warmupPlan,
  type WarmupPlan,
  type WarmupResult,
} from "@/utils/accounts/warmup";
import type { WarmupData } from "./useWarmupData";
import css from "./WarmupSetup.module.css";

const durationAtom = atomWithStorage<Duration>("warmup-minutes", 10, undefined, {
  getOnInit: true,
});
const icons = { wake: IconBolt, see: IconEye, decide: IconTarget, opening: IconChessKnight };
const clock = (s: number) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");

function Dial({ plan }: { plan: WarmupPlan }) {
  const { t } = useTranslation();
  const total = plan.minutes * 60;
  return (
    <div className={css.dial} aria-hidden="true">
      <svg viewBox="0 0 200 200">
        {Array.from({ length: 60 }, (_, i) => (
          <path
            key={i}
            d={i % 5 ? "M100 20v3" : "M100 20v7"}
            transform={`rotate(${i * 6} 100 100)`}
            stroke="var(--cb-text-muted)"
            opacity={i % 5 ? 0.45 : 0.9}
          />
        ))}
        {plan.stages.map((stage, i) => {
          const start = plan.stages.slice(0, i).reduce((sum, s) => sum + plan.seconds[s], 0);
          const length = (plan.seconds[stage] / total) * 100;
          const gap = plan.stages.length === 1 ? 0 : 2.8;
          return (
            <circle
              key={stage}
              data-stage={stage}
              cx="100"
              cy="100"
              r="91"
              fill="none"
              stroke="var(--tone)"
              strokeWidth="9"
              strokeLinecap="round"
              pathLength="100"
              strokeDasharray={`${length - gap} 100`}
              transform={`rotate(${-90 + (360 * start) / total + gap * 1.8} 100 100)`}
            />
          );
        })}
      </svg>
      <IconFlame size={29} color="var(--cb-caramel)" />
      <strong>{clock(total)}</strong>
      <span>{t("Warmup.Estimate")}</span>
    </div>
  );
}

export function WarmupSetup({
  data,
  history,
  onStart,
}: {
  data: WarmupData;
  history: WarmupResult[];
  onStart: (plan: WarmupPlan) => void;
}) {
  const { t, i18n } = useTranslation();
  const [saved, setMinutes] = useAtom(durationAtom);
  const minutes = DURATIONS.includes(saved) ? saved : 10;
  const available = STAGES.filter((s) =>
    s === "opening" ? data.openings.length : data.pool.some((p) => p.level === s),
  );
  const [excluded, setExcluded] = useState<Stage[]>([]);
  const selected = available.filter((s) => !excluded.includes(s));
  const plan = warmupPlan(minutes, selected.length ? selected : available);
  const recent = history.slice(-5).reverse();
  return (
    <div className={css.scroll}>
      <main className={css.content}>
        <h1>{t("Warmup.Title")}</h1>
        <p>{t("Warmup.Source", { count: data.games })}</p>
        <section className={css.panel}>
          <div className={css.timer}>
            <Dial plan={plan} />
            <SegmentedControl
              fullWidth
              radius="xl"
              value={String(minutes)}
              data={DURATIONS.map((m) => ({ label: m + " min", value: String(m) }))}
              onChange={(v) => setMinutes(Number(v) as Duration)}
            />
            <Button
              fullWidth
              size="md"
              radius="xl"
              leftSection={<IconPlayerPlayFilled size={17} />}
              onClick={() => onStart(plan)}
            >
              {t("Warmup.Begin")}
            </Button>
          </div>
          <div className={css.list}>
            <h2>{t("Warmup.Choose")}</h2>
            {available.map((s) => {
              const Icon = icons[s];
              const active = plan.stages.includes(s);
              const locked = active && plan.stages.length === 1;
              return (
                <button
                  type="button"
                  className={css.row}
                  key={s}
                  data-stage={s}
                  aria-pressed={active}
                  disabled={locked}
                  onClick={() =>
                    setExcluded(active ? [...excluded, s] : excluded.filter((x) => x !== s))
                  }
                >
                  <span className={css.icon}>
                    <Icon size={23} stroke={1.8} />
                  </span>
                  <span>
                    <b>{t("Warmup.Stage." + s)}</b>
                    <small>{t("Warmup.About." + s)}</small>
                  </span>
                  <strong>{active ? clock(plan.seconds[s]) : "—"}</strong>
                  <span className={css.check}>{active && <IconCheck size={14} stroke={3} />}</span>
                </button>
              );
            })}
          </div>
        </section>
        {data.games < ENOUGH_GAMES && (
          <p>{t("Warmup.Few", { n: data.games, enough: ENOUGH_GAMES })}</p>
        )}
        {recent.length > 0 && (
          <section className={css.history}>
            <h2>{t("Warmup.Recent")}</h2>
            <table>
              <thead>
                <tr>
                  <th>{t("Warmup.Session")}</th>
                  {STAGES.map((s) => (
                    <th key={s}>{t("Warmup.Stage." + s)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.at}>
                    <th>
                      {new Date(r.at).toLocaleString(i18n.language, {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      · {r.minutes ?? 10} min
                    </th>
                    {STAGES.map((s) => {
                      const { right, total } = r.scores[s];
                      return (
                        <td key={s} data-perfect={(total && right === total) || undefined}>
                          {total ? right + "/" + total : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </main>
    </div>
  );
}
