import { Paper, Progress, Table, Text } from "@mantine/core";
import { IconChess, IconChessKing, IconChessKnight } from "@tabler/icons-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { CLASSIFICATION_COLORS } from "@/components/icons/classification/glyphs";
import { GAME_PHASES, phaseAccuracy, phaseOfPly } from "@/utils/classification/phases";
import type { Classification } from "@/utils/classification/types";
import type { GameReport } from "@/utils/reports/format";
import classes from "./PhaseAccuracy.module.css";

const PHASE_ICONS = {
  opening: IconChess,
  middlegame: IconChessKnight,
  endgame: IconChessKing,
};

/** Grades for phase averages on the CookieBoard accuracy scale. */
const GRADES: readonly { min: number; classification: Classification }[] = [
  { min: 95, classification: "best" },
  { min: 85, classification: "excellent" },
  { min: 75, classification: "good" },
  { min: 60, classification: "inaccuracy" },
  { min: 40, classification: "mistake" },
];

function PhaseScore({
  value,
  format,
  count,
}: {
  value: number | null;
  format: Intl.NumberFormat;
  count: number;
}) {
  const { t } = useTranslation();
  if (value === null) {
    return (
      <Text c="dimmed" size="sm" ta="center">
        —
      </Text>
    );
  }

  const accuracy = Math.round(value * 10) / 10;
  const grade = GRADES.find(({ min }) => accuracy >= min)?.classification ?? "blunder";
  return (
    <div className={classes.score}>
      <div className={classes.result}>
        <ClassificationIcon classification={grade} size={18} title={false} />
        <Text span size="sm" fw={700} className={classes.number}>
          {format.format(accuracy / 100)}
        </Text>
      </div>
      <Text size="xs" c="dimmed" ta="center">
        {t("Databases.Moves", { count })}
      </Text>
      <Progress
        aria-hidden="true"
        value={accuracy}
        color={CLASSIFICATION_COLORS[grade]}
        bg="var(--cb-hover)"
        size={3}
      />
    </div>
  );
}

export function PhaseAccuracy({
  report,
  middlegamePly,
  endgamePly,
}: {
  report: GameReport;
  middlegamePly: number | null;
  endgamePly: number | null;
}) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const acc = phaseAccuracy(report.classified, middlegamePly, endgamePly);
  const counts = {
    opening: { white: 0, black: 0 },
    middlegame: { white: 0, black: 0 },
    endgame: { white: 0, black: 0 },
  };
  for (const move of report.classified) {
    if (move.accuracy !== null)
      counts[phaseOfPly(move.ply, middlegamePly, endgamePly)][move.color]++;
  }
  const format = new Intl.NumberFormat(i18n.resolvedLanguage, {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const labels = {
    opening: t("Board.Analysis.Opening"),
    middlegame: t("Board.Analysis.Middlegame"),
    endgame: t("Board.Analysis.Endgame"),
  };

  return (
    <Paper component="section" aria-labelledby={titleId} withBorder p="md">
      <Text id={titleId} component="h3" size="sm" fw={700}>
        {t("Report.PhaseAccuracy")}
      </Text>
      <Table aria-labelledby={titleId} layout="fixed" className={classes.table}>
        <colgroup>
          <col className={classes.phaseColumn} />
          <col />
          <col />
        </colgroup>
        <Table.Thead>
          <Table.Tr>
            <Table.Td />
            <Table.Th scope="col" ta="center">
              {t("Common.WHITE")}
              {report.players.white && (
                <Text size="xs" truncate title={report.players.white}>
                  {report.players.white}
                </Text>
              )}
            </Table.Th>
            <Table.Th scope="col" ta="center">
              {t("Common.BLACK")}
              {report.players.black && (
                <Text size="xs" truncate title={report.players.black}>
                  {report.players.black}
                </Text>
              )}
            </Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {GAME_PHASES.map((phase) => {
            const Icon = PHASE_ICONS[phase];
            return (
              <Table.Tr key={phase}>
                <Table.Th scope="row">
                  <div className={classes.phase}>
                    <Icon size={17} stroke={1.65} aria-hidden />
                    {labels[phase]}
                  </div>
                </Table.Th>
                <Table.Td>
                  <PhaseScore
                    value={acc[phase].white}
                    count={counts[phase].white}
                    format={format}
                  />
                </Table.Td>
                <Table.Td>
                  <PhaseScore
                    value={acc[phase].black}
                    count={counts[phase].black}
                    format={format}
                  />
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Paper>
  );
}
