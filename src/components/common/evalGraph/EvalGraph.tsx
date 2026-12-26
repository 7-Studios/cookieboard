import { useElementSize } from "@mantine/hooks";
import { memo, type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import classes from "./EvalGraph.module.css";

export interface EvalSeries {
  id: string;
  label: string;
  color: string;
  /** White's win% (0–100) per point; null = not analysed. */
  values: (number | null)[];
  /** Fill the area under the curve (chess.com style). */
  fill?: boolean;
  /** Optional draw probability (0–100) stacked on top of `values` (WDL mode). */
  drawBand?: (number | null)[];
}

export interface EvalMarker {
  index: number;
  color: string;
}

export interface PhaseLine {
  index: number;
  label: string;
}

const BG = "#1D1E24";
const FILL = "rgba(247, 242, 236, 0.92)";
const MID = "rgba(119, 115, 110, 0.7)";
const CURRENT = "#DCA574";

/** Carries the last known value over gaps so areas stay continuous. */
function carry(values: (number | null)[], start = 50): number[] {
  let last = start;
  return values.map((v) => {
    if (v !== null && Number.isFinite(v)) last = v;
    return last;
  });
}

function EvalGraph({
  series,
  markers = [],
  phases = [],
  currentIndex,
  height = 140,
  onSelect,
  renderTooltip,
  legend = false,
}: {
  series: EvalSeries[];
  markers?: EvalMarker[];
  phases?: PhaseLine[];
  currentIndex?: number | null;
  height?: number;
  onSelect?: (index: number) => void;
  renderTooltip?: (index: number) => ReactNode;
  legend?: boolean;
}) {
  const { ref, width } = useElementSize();
  const [hover, setHover] = useState<number | null>(null);
  const count = Math.max(0, ...series.map((s) => s.values.length));
  const w = Math.max(1, width);
  const h = height;

  const { x, y } = useMemo(
    () => ({
      x: (i: number) => (count <= 1 ? w / 2 : (i / (count - 1)) * w),
      y: (v: number) => (1 - v / 100) * h,
    }),
    [w, h, count],
  );

  const paths = useMemo(
    () =>
      series.map((s) => {
        const vals = carry(s.values);
        const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
        const line = pts.length ? `M${pts.join("L")}` : "";
        const area = pts.length ? `M${x(0)},${h}L${pts.join("L")}L${x(vals.length - 1)},${h}Z` : "";
        let draw = "";
        if (s.drawBand) {
          const d = carry(s.drawBand, 0);
          const top = vals.map(
            (v, i) => `${x(i).toFixed(1)},${y(Math.min(100, v + d[i])).toFixed(1)}`,
          );
          const bottom = [...pts].reverse();
          draw = `M${top.join("L")}L${bottom.join("L")}Z`;
        }
        return { id: s.id, line, area, draw, values: vals };
      }),
    [series, x, y, h],
  );

  const indexFromEvent = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / Math.max(1, rect.width);
    return Math.max(0, Math.min(count - 1, Math.round(rel * (count - 1))));
  };

  const { t } = useTranslation();
  const primary = paths[0];
  const tooltipLeft =
    hover !== null ? Math.min(Math.max(x(hover) - 70, 0), Math.max(0, w - 170)) : 0;

  return (
    <div ref={ref} className={classes.root}>
      <svg
        className={classes.svg}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={t("Games.Chart")}
        onMouseMove={(e) => count > 0 && setHover(indexFromEvent(e))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => count > 0 && onSelect?.(indexFromEvent(e))}
      >
        <rect x={0} y={0} width={w} height={h} fill={BG} rx={10} />
        {paths.map((p, i) =>
          series[i].fill ? (
            <g key={p.id}>
              {p.draw && <path d={p.draw} fill="rgba(119, 115, 110, 0.75)" />}
              <path d={p.area} fill={FILL} />
            </g>
          ) : null,
        )}
        <line x1={0} x2={w} y1={h / 2} y2={h / 2} stroke={MID} strokeDasharray="4 4" />
        {phases.map((ph) => (
          <g key={ph.label}>
            <line
              x1={x(ph.index)}
              x2={x(ph.index)}
              y1={0}
              y2={h}
              stroke="rgba(119, 115, 110, 0.55)"
              strokeDasharray="3 4"
            />
            <text
              x={x(ph.index) > w - 80 ? x(ph.index) - 4 : x(ph.index) + 4}
              textAnchor={x(ph.index) > w - 80 ? "end" : "start"}
              y={h - 6}
              fontSize={10}
              fill="#77736E"
            >
              {ph.label}
            </text>
          </g>
        ))}
        {paths.map((p, i) =>
          series[i].fill ? null : (
            <path
              key={p.id}
              d={p.line}
              fill="none"
              stroke={series[i].color}
              strokeWidth={2}
              strokeLinejoin="round"
            />
          ),
        )}
        {currentIndex !== null && currentIndex !== undefined && currentIndex < count && (
          <line
            x1={x(currentIndex)}
            x2={x(currentIndex)}
            y1={0}
            y2={h}
            stroke={CURRENT}
            strokeWidth={2}
          />
        )}
        {hover !== null && (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={0}
            y2={h}
            stroke="rgba(247,242,236,0.5)"
            strokeWidth={1}
          />
        )}
        {primary &&
          markers.map((m) => (
            <circle
              key={m.index}
              cx={x(m.index)}
              cy={y(primary.values[m.index] ?? 50)}
              r={4.5}
              fill={m.color}
              stroke={BG}
              strokeWidth={1.5}
            />
          ))}
      </svg>
      {hover !== null && renderTooltip && (
        <div className={classes.tooltip} style={{ left: tooltipLeft }}>
          {renderTooltip(hover)}
        </div>
      )}
      {legend && (
        <div className={classes.legend}>
          {series.map((s) => (
            <span key={s.id} className={classes.legendItem}>
              <span className={classes.swatch} style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default memo(EvalGraph);
