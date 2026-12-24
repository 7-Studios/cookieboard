import { useElementSize } from "@mantine/hooks";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import type { WinCurve } from "@/utils/reports/latest";
import { smoothPath } from "@/utils/smoothPath";
import classes from "./GameCurve.module.css";

/** Room around the line for its rounded ends and the error icons. */
const PAD = 8;
const ICON = 15;

/**
 * The winning chances of `side` through a game: a soft line, green above the
 * middle and red below it, with an icon on each serious error.
 */
export function GameCurve({
  curve,
  side,
  all,
}: {
  curve: WinCurve;
  side: "white" | "black";
  /** Mark the errors of both players. */
  all: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const { ref, width, height } = useElementSize();
  const values = side === "white" ? curve.white : curve.white.map((v) => 100 - v);
  const x = (i: number) => PAD + (i / Math.max(1, values.length - 1)) * (width - 2 * PAD);
  const y = (v: number) => PAD + (1 - v / 100) * (height - 2 * PAD);
  const middle = height / 2;
  const line = smoothPath(values.map((v, i) => [x(i), y(v)]));
  const vertical = { gradientUnits: "userSpaceOnUse", x1: 0, y1: 0, x2: 0, y2: height } as const;
  return (
    <div ref={ref} className={classes.curve}>
      {width > 0 && (
        <>
          <svg width={width} height={height} role="img" aria-label={t("Games.Chart")}>
            <defs>
              <linearGradient id={`${id}-area`} {...vertical}>
                <stop offset="0" stopColor="var(--cb-success)" stopOpacity={0.5} />
                <stop offset="0.5" stopColor="var(--cb-success)" stopOpacity={0} />
                <stop offset="0.5" stopColor="var(--cb-error)" stopOpacity={0} />
                <stop offset="1" stopColor="var(--cb-error)" stopOpacity={0.5} />
              </linearGradient>
              <linearGradient id={`${id}-line`} {...vertical}>
                <stop offset="0.44" stopColor="var(--cb-success)" />
                <stop offset="0.5" stopColor="var(--cb-text)" />
                <stop offset="0.56" stopColor="var(--cb-error)" />
              </linearGradient>
            </defs>
            <path
              d={`${line}L${x(values.length - 1)} ${middle}L${x(0)} ${middle}z`}
              fill={`url(#${id}-area)`}
            />
            <path d={`M0 ${middle}H${width}`} className={classes.middle} />
            <path d={line} className={classes.line} stroke={`url(#${id}-line)`} />
          </svg>
          {curve.errors
            .filter((e) => all || e.color === side)
            .map((e) => (
              <span
                key={e.ply}
                className={classes.error}
                style={{ left: x(e.ply), top: y(values[e.ply]) }}
              >
                <ClassificationIcon classification={e.kind} size={ICON} title={false} />
              </span>
            ))}
        </>
      )}
    </div>
  );
}
