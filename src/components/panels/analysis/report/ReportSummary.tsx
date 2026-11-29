import { ActionIcon, Group, Paper, Stack, Text, Tooltip } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import cx from "clsx";
import dayjs from "dayjs";
import { useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { CLASSIFICATION_COLORS } from "@/components/icons/classification/glyphs";
import { averageCentipawnLoss } from "@/utils/classification/acpl";
import { estimateGameRating } from "@/utils/classification/gameRating";
import { type Classification, CLASSIFICATIONS } from "@/utils/classification/types";
import { formatGoMode, type GameReport } from "@/utils/reports/format";
import classes from "./report.module.css";

/** ACPL of both sides from a saved report's engine scores. */
export function reportAcpl(report: GameReport) {
  return averageCentipawnLoss(
    report.analysis.map((a) => a.best[0]?.score.value),
    report.classified.map((m) => m.color),
  );
}

/**
 * chess.com Game Review-style accuracy: player name, the accuracy in a box of the
 * player's color (light for White, dark for Black) and the ACPL underneath.
 */
export function AccuracyTiles({
  white,
  black,
  whiteName,
  blackName,
  whiteAcpl,
  blackAcpl,
}: {
  white: number;
  black: number;
  whiteName: string;
  blackName: string;
  whiteAcpl?: number;
  blackAcpl?: number;
}) {
  const { t } = useTranslation();
  return (
    <div className={classes.accuracyRow}>
      {(
        [
          ["white", white, whiteName, whiteAcpl],
          ["black", black, blackName, blackAcpl],
        ] as const
      ).map(([color, value, name, acpl]) => (
        <div key={color} className={classes.accuracyTile}>
          <div className={classes.playerLine}>
            <span
              className={cx(
                classes.sideDot,
                color === "white" ? classes.sideWhite : classes.sideBlack,
              )}
            />
            <Text size="sm" fw={600} className={classes.playerName}>
              {name}
            </Text>
          </div>
          <div
            className={cx(
              classes.accuracyBox,
              color === "white" ? classes.accuracyBoxWhite : classes.accuracyBoxBlack,
            )}
          >
            {value.toFixed(1)}
          </div>
          <Text size="xs" c="dimmed" fw={600} tt="uppercase" className={classes.accuracyLabel}>
            {t("Board.Analysis.Accuracy")}
          </Text>
          {acpl !== undefined && (
            <Tooltip label={t("Report.AcplHint")} withArrow multiline w={220}>
              <Text size="xs" c="dimmed" className={classes.acpl}>
                {t("Report.AverageLoss", { cp: Math.round(acpl) })}
              </Text>
            </Tooltip>
          )}
        </div>
      ))}
    </div>
  );
}

/** Count per Game Review category: white count · icon and label · black count. */
export function ClassificationTable({
  white,
  black,
  onJump,
}: {
  white: Record<Classification, number>;
  black: Record<Classification, number>;
  onJump?: (classification: Classification, color: "white" | "black") => void;
}) {
  const { t } = useTranslation();
  const count = (c: Classification, color: "white" | "black", n: number) =>
    n > 0 && onJump ? (
      <button
        type="button"
        className={classes.countButton}
        style={{ color: CLASSIFICATION_COLORS[c] }}
        onClick={() => onJump(c, color)}
      >
        {n}
      </button>
    ) : (
      <span style={{ color: CLASSIFICATION_COLORS[c] }}>{n}</span>
    );

  return (
    <table className={classes.countsTable}>
      <tbody>
        {CLASSIFICATIONS.map((c) => {
          const w = white[c];
          const b = black[c];
          return (
            <tr key={c}>
              <td className={classes.countCell}>{count(c, "white", w)}</td>
              <td>
                <span className={classes.labelCell}>
                  <ClassificationIcon classification={c} size={20} />
                  <span style={{ color: CLASSIFICATION_COLORS[c] }}>
                    {t(`Classification.${c}`)}
                  </span>
                </span>
              </td>
              <td className={classes.countCell}>{count(c, "black", b)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Estimated rating of each side's play in this game (see utils/classification/gameRating). */
export function GameRatingRow({ white, black }: { white: number | null; black: number | null }) {
  const { t } = useTranslation();
  return (
    <div className={classes.ratingRow}>
      {(
        [
          ["white", white],
          ["black", black],
        ] as const
      ).map(([color, value], i) => (
        <div
          key={color}
          className={cx(
            classes.ratingBox,
            color === "white" ? classes.accuracyBoxWhite : classes.accuracyBoxBlack,
          )}
          style={{ order: i === 0 ? 0 : 2 }}
        >
          {value ?? "—"}
        </div>
      ))}
      <Tooltip label={t("Report.GameRatingHint")} withArrow multiline w={240}>
        <Text size="sm" fw={700} className={classes.ratingLabel} style={{ order: 1 }}>
          {t("Report.GameRating")}
        </Text>
      </Tooltip>
    </div>
  );
}

/** The side's result from the PGN result tag ("1-0", "0-1", "1/2-1/2"). */
function resultOf(result: string | null | undefined, color: "white" | "black") {
  if (result === "1/2-1/2") return "draw" as const;
  if (result === "1-0") return color === "white" ? ("win" as const) : ("loss" as const);
  if (result === "0-1") return color === "black" ? ("win" as const) : ("loss" as const);
  return null;
}

/** chess.com-style report summary: accuracies and a count per classification. */
export function ReportSummary({ report, onClose }: { report: GameReport; onClose: () => void }) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const goToMove = useStore(store, (s) => s.goToMove);
  const acpl = useMemo(() => reportAcpl(report), [report]);
  const headers = useStore(store, (s) => s.headers);
  const ratings = useMemo(() => {
    const rating = (color: "white" | "black", elo: number | null | undefined) =>
      estimateGameRating({
        accuracy: report.summary[color].accuracy,
        moves: report.classified.filter((m) => m.color === color && m.accuracy !== null).length,
        rating: elo,
        result: resultOf(headers.result, color),
      });
    return {
      white: rating("white", headers.white_elo),
      black: rating("black", headers.black_elo),
    };
  }, [report, headers.white_elo, headers.black_elo, headers.result]);

  const jumpTo = (classification: Classification, color: "white" | "black") => {
    const move = report.classified.find(
      (m) => m.classification === classification && m.color === color,
    );
    if (move) goToMove(Array(move.ply).fill(0), { sound: true });
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="md">
        <Group justify="space-between" wrap="nowrap">
          <div>
            <Text fw={700}>{t("Report.Summary")}</Text>
            <Text size="xs" c="dimmed">
              {report.engine.name} · {formatGoMode(report.goMode)} ·{" "}
              {dayjs(report.createdAt).format("DD/MM/YYYY HH:mm")}
            </Text>
          </div>
          <Tooltip label={t("Report.Close")}>
            <ActionIcon onClick={onClose} aria-label={t("Report.Close")}>
              <IconX size="1rem" />
            </ActionIcon>
          </Tooltip>
        </Group>

        <AccuracyTiles
          white={report.summary.white.accuracy}
          black={report.summary.black.accuracy}
          whiteName={report.players.white || t("Common.WHITE")}
          blackName={report.players.black || t("Common.BLACK")}
          whiteAcpl={acpl.white}
          blackAcpl={acpl.black}
        />

        <ClassificationTable
          white={report.summary.white.counts}
          black={report.summary.black.counts}
          onJump={jumpTo}
        />

        <GameRatingRow white={ratings.white} black={ratings.black} />
      </Stack>
    </Paper>
  );
}
