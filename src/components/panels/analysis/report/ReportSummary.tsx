import { ActionIcon, Group, Paper, Stack, Text, Tooltip } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import cx from "clsx";
import dayjs from "dayjs";
import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { CLASSIFICATION_COLORS } from "@/components/icons/classification/glyphs";
import { type Classification, CLASSIFICATIONS } from "@/utils/classification/types";
import { formatGoMode, type GameReport } from "@/utils/reports/format";
import classes from "./report.module.css";

export function AccuracyTiles({
  white,
  black,
  whiteName,
  blackName,
}: {
  white: number;
  black: number;
  whiteName: string;
  blackName: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={classes.accuracyRow}>
      {(
        [
          ["white", white, whiteName],
          ["black", black, blackName],
        ] as const
      ).map(([color, value, name]) => (
        <div key={color} className={classes.accuracyTile}>
          <Text size="xs" c="dimmed" className={classes.playerName}>
            {name}
          </Text>
          <span
            className={cx(
              classes.accuracyValue,
              color === "white" ? classes.whiteValue : classes.blackValue,
            )}
          >
            {value.toFixed(1)}
          </span>
          <Text size="xs" c="dimmed">
            {t("Board.Analysis.Accuracy")}
          </Text>
        </div>
      ))}
    </div>
  );
}

/** chess.com-style report summary: accuracies and a count per classification. */
export function ReportSummary({ report, onClose }: { report: GameReport; onClose: () => void }) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const goToMove = useStore(store, (s) => s.goToMove);

  const jumpTo = (classification: Classification, color: "white" | "black") => {
    const move = report.classified.find(
      (m) => m.classification === classification && m.color === color,
    );
    if (move) goToMove(Array(move.ply).fill(0));
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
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
        />

        <table className={classes.countsTable}>
          <thead>
            <tr>
              <th />
              <th className={classes.countCell}>{t("Common.WHITE")}</th>
              <th className={classes.countCell}>{t("Common.BLACK")}</th>
            </tr>
          </thead>
          <tbody>
            {CLASSIFICATIONS.map((c) => {
              const w = report.summary.white.counts[c];
              const b = report.summary.black.counts[c];
              return (
                <tr key={c}>
                  <td>
                    <span className={classes.labelCell}>
                      <ClassificationIcon classification={c} size={20} />
                      <span style={{ color: w + b > 0 ? CLASSIFICATION_COLORS[c] : undefined }}>
                        {t(`Classification.${c}`)}
                      </span>
                    </span>
                  </td>
                  {(
                    [
                      ["white", w],
                      ["black", b],
                    ] as const
                  ).map(([color, n]) => (
                    <td key={color} className={classes.countCell}>
                      {n > 0 ? (
                        <button
                          type="button"
                          className={classes.countButton}
                          style={{ color: CLASSIFICATION_COLORS[c] }}
                          onClick={() => jumpTo(c, color)}
                        >
                          {n}
                        </button>
                      ) : (
                        <span className={classes.zero}>0</span>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Stack>
    </Paper>
  );
}
