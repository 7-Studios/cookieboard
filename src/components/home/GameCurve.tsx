import { useElementSize } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import type { WinCurve } from "@/utils/reports/latest";
import { smoothPath } from "@/utils/smoothPath";
import classes from "./GameCurve.module.css";

const ICON = 15;
/** Keeps the error icons whole at the edges of the chart. */
const EDGE = ICON / 2 + 3;

/**
 * The winning chances through a game, as in the review: the light area is White's
 * and the dark one Black's, with an icon on each serious error of `side`.
 */
export function GameCurve({
  curve,
  side,
}: {
  curve: WinCurve;
  /** Whose errors to mark; null marks both players'. */
  side: "white" | "black" | null;
}) {
  const { t } = useTranslation();
  const { ref, width, height } = useElementSize();
  const values = curve.white;
  const x = (i: number) => (i / Math.max(1, values.length - 1)) * width;
  const y = (v: number) => (1 - v / 100) * height;
  const inside = (v: number, size: number) => Math.min(size - EDGE, Math.max(EDGE, v));
  const line = smoothPath(values.map((v, i) => [x(i), y(v)]));
  return (
    <div ref={ref} className={classes.curve}>
      {width > 0 && (
        <>
          <svg width={width} height={height} role="img" aria-label={t("Games.Chart")}>
            <path d={`${line}L${width} ${height}L0 ${height}z`} className={classes.white} />
            <path d={`M0 ${height / 2}H${width}`} className={classes.middle} />
          </svg>
          {curve.errors
            .filter((e) => !side || e.color === side)
            .map((e) => (
              <span
                key={e.ply}
                className={classes.error}
                style={{ left: inside(x(e.ply), width), top: inside(y(values[e.ply]), height) }}
              >
                <ClassificationIcon classification={e.kind} size={ICON} title={false} />
              </span>
            ))}
        </>
      )}
    </div>
  );
}
