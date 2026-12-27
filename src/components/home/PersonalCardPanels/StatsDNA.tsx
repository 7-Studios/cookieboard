import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconDna2 } from "@tabler/icons-react";
import useSWR from "swr";
import { commands } from "@/bindings";
import { checked } from "@/utils/reports/archive";
import type { Accuracy } from "@/utils/accounts/accuracy";
import type { Game } from "@/utils/accounts/stats";
import {
  dna,
  history,
  percent,
  readLine,
  traits,
  type Trait,
  type Lines,
  type Readings,
} from "@/utils/accounts/dna";
import panel from "./StatsTime.module.css";
import css from "./StatsDNA.module.css";

const point = (i: number, r: number) => {
  const a = (2 * Math.PI * i) / traits.length;
  return [150 + r * Math.sin(a), 150 - r * Math.cos(a)];
};
const percentText = (v: number | null) => (v === null ? "—" : v + "%");
function Radar({ sets, selected }: { sets: Readings[]; selected: Trait }) {
  return (
    <svg viewBox="0 0 300 300" className={css.radar} aria-hidden>
      {[1, 2, 3, 4].map((r) => (
        <polygon
          key={r}
          fill="none"
          stroke="var(--cb-divider)"
          points={traits.map((_, i) => point(i, r * 29).join(",")).join(" ")}
        />
      ))}
      {traits.map((k, i) => {
        const [x, y] = point(i, 116),
          [cx, cy] = point(i, 134);
        return (
          <g key={k}>
            <line x1="150" y1="150" x2={x} y2={y} stroke="var(--cb-divider)" />
            <circle
              cx={cx}
              cy={cy}
              r="11"
              fill={selected === k ? "var(--cb-caramel)" : "var(--cb-surface-high)"}
            />
            <text
              x={cx}
              y={cy + 4}
              fontSize="12"
              textAnchor="middle"
              fill={selected === k ? "var(--cb-bg)" : "var(--cb-text-secondary)"}
            >
              {i + 1}
            </text>
          </g>
        );
      })}
      {sets.map((set, j) => {
        const coords = traits.map((k, i) => {
          const v = percent(set[k]);
          return v === null ? null : point(i, 1.16 * v);
        });
        const color = j ? "var(--cb-text-secondary)" : "var(--cb-caramel)";
        return (
          <g key={j} stroke={color} fill={color}>
            {coords.every((c) => c !== null) && (
              <polygon
                points={coords.map((c) => c.join(",")).join(" ")}
                stroke="none"
                fillOpacity={j ? 0 : 0.13}
              />
            )}
            {coords.map((p, i) => {
              if (!p) return null;
              const next = coords[(i + 1) % coords.length];
              return (
                <g key={i}>
                  {next && (
                    <line
                      x1={p[0]}
                      y1={p[1]}
                      x2={next[0]}
                      y2={next[1]}
                      strokeWidth="2"
                      strokeDasharray={j ? "4 4" : undefined}
                    />
                  )}
                  <circle cx={p[0]} cy={p[1]} r={selected === traits[i] ? 5 : 2.5} />
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

export function StatsDNA({ games, scores }: { games: Game[]; scores?: Map<string, Accuracy> }) {
  const { t, i18n } = useTranslation();
  const date = (raw: string) => {
    const parsed = new Date(raw.replaceAll(".", "-") + "T12:00:00");
    return Number.isFinite(parsed.getTime())
      ? parsed.toLocaleDateString(i18n.resolvedLanguage)
      : "—";
  };
  const labels = {
    attack: [t("DNA.Attack"), t("DNA.AttackInfo")],
    development: [t("DNA.Development"), t("DNA.DevelopmentInfo")],
    castle: [t("DNA.Castle"), t("DNA.CastleInfo")],
    tactics: [t("DNA.Tactics"), t("DNA.TacticsInfo")],
    defense: [t("DNA.Defense"), t("DNA.DefenseInfo")],
    clock: [t("DNA.Clock"), t("DNA.ClockInfo")],
    endgame: [t("DNA.Endgame"), t("DNA.EndgameInfo")],
    conversion: [t("DNA.Conversion"), t("DNA.ConversionInfo")],
    recovery: [t("DNA.Recovery"), t("DNA.RecoveryInfo")],
  };
  const [selected, pick] = useState<Trait>("attack");
  const [compare, setCompare] = useState(false);
  const split = compare && games.length >= 10;
  const {
    data: lines,
    error,
    isLoading,
  } = useSWR(
    ["dnaLines", games.map((g) => [g.file, g.player, g.report_hash])],
    async () => {
      const result: Lines = new Map();
      const wanted = new Set(games.map((g) => g.report_hash));
      for (const [file, player] of new Map(games.map((g) => [g.file, g.player]))) {
        const rows = checked(await commands.analysisGames(file, player));
        let start = performance.now();
        for (const { hash, line } of rows) {
          if (!wanted.has(hash) || result.has(hash)) continue;
          result.set(hash, readLine(line));
          if (performance.now() - start > 14) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            start = performance.now();
          }
        }
      }
      return result;
    },
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  const { sets, bins, reports } = useMemo(() => {
    const data = scores ?? new Map(),
      moves = lines ?? new Map();
    const mid = Math.floor(games.length / 2);
    const full = dna(games, data, moves);
    return {
      sets: split
        ? [dna(games.slice(mid), data, moves).values, dna(games.slice(0, mid), data, moves).values]
        : [full.values],
      bins: history(games, data, moves),
      reports: full.reports,
    };
  }, [games, scores, lines, split]);
  const reading = sets[0][selected];
  return (
    <section className={panel.panel}>
      <div className={panel.header}>
        <div className={panel.title}>
          <span className={panel.emblem}>
            <IconDna2 size={25} />
          </span>
          <div>
            <h3>{t("DNA.Title")}</h3>
            <p>{t("DNA.Sample", { n: games.length, reports })}</p>
          </div>
        </div>
        {games.length >= 10 && (
          <div className={panel.segment}>
            <button type="button" aria-pressed={!split} onClick={() => setCompare(false)}>
              {t("DNA.All")}
            </button>
            <button type="button" aria-pressed={split} onClick={() => setCompare(true)}>
              {t("DNA.Compare")}
            </button>
          </div>
        )}
      </div>
      {isLoading ? (
        <small role="status">{t("DNA.Loading")}</small>
      ) : (
        <>
          {error && <small>{t("DNA.LoadError")}</small>}
          {scores && reports === 0 && <small>{t("DNA.NeedReports")}</small>}
          <div className={css.layout}>
            <div>
              <Radar sets={sets} selected={selected} />
              <div className={css.legend}>
                {split ? (
                  <>
                    <b>
                      {t("DNA.Recent")} · {date(games[Math.floor(games.length / 2)].date)} –{" "}
                      {date(games[games.length - 1].date)}
                    </b>
                    <br />
                    {t("DNA.Earlier")} · {date(games[0].date)} –{" "}
                    {date(games[Math.floor(games.length / 2) - 1].date)}
                  </>
                ) : (
                  t("DNA.Scale")
                )}
              </div>
            </div>
            <div>
              {traits.map((k, i) => {
                const v = percent(sets[0][k]);
                return (
                  <button
                    key={k}
                    type="button"
                    className={css.row}
                    onClick={() => pick(k)}
                    aria-pressed={selected === k}
                  >
                    <span>{i + 1}</span>
                    <strong>{labels[k][0]}</strong>
                    <div className={css.track}>
                      <div style={{ width: (v ?? 0) + "%" }} />
                    </div>
                    <b>{percentText(v)}</b>
                    {split && <span>{percentText(percent(sets[1][k]))}</span>}
                  </button>
                );
              })}
            </div>
          </div>
          <div className={css.detail}>
            <strong>
              {labels[selected][0]} · {percentText(percent(reading))}
            </strong>
            <p>{labels[selected][1]}</p>
            <small>
              {sets
                .map((set, i) => {
                  const r = set[selected];
                  const text = r.n
                    ? t(selected === "endgame" ? "DNA.Average" : "DNA.Fraction", {
                        sum: r.sum,
                        n: r.n,
                      })
                    : t("DNA.Missing");
                  return (split ? (i ? t("DNA.Earlier") : t("DNA.Recent")) + " · " : "") + text;
                })
                .join(" / ")}
            </small>
            {bins.length >= 2 && (
              <>
                <h4>{t("DNA.Trend")}</h4>
                <div className={css.bins}>
                  {bins.map((bin, i) => {
                    const v = percent(bin.values[selected]);
                    return (
                      <div
                        key={i}
                        title={t("DNA.Range", { from: date(bin.from), to: date(bin.to), n: bin.n })}
                      >
                        <b>{percentText(v)}</b>
                        <div className={css.track}>
                          <div style={{ width: (v ?? 0) + "%" }} />
                        </div>
                        <small>{date(bin.to)}</small>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          <small>{t("DNA.Note")}</small>
        </>
      )}
    </section>
  );
}
