import { Group, Paper, Progress, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { GAME_PHASES, phaseAccuracy } from "@/utils/classification/phases";
import type { GameReport } from "@/utils/reports/format";

function Bar({ value, light }: { value: number | null; light: boolean }) {
  return (
    <Group gap={6} wrap="nowrap" style={{ flex: 1 }}>
      <Progress
        value={value ?? 0}
        size="sm"
        radius="xl"
        color={light ? "#F7F2EC" : "#77736E"}
        style={{ flex: 1 }}
        bg="var(--cb-hover)"
      />
      <Text size="xs" fw={700} w="2.4rem" ta="right" c={value === null ? "dimmed" : undefined}>
        {value === null ? "–" : value.toFixed(0)}
      </Text>
    </Group>
  );
}

/** Accuracy per game phase (opening / middlegame / endgame) for both players. */
export function PhaseAccuracy({
  report,
  middlegamePly,
  endgamePly,
}: {
  report: GameReport;
  middlegamePly: number | null;
  endgamePly: number | null;
}) {
  const { t } = useTranslation();
  const acc = phaseAccuracy(report.classified, middlegamePly, endgamePly);
  const labels = {
    opening: t("Board.Analysis.Opening"),
    middlegame: t("Board.Analysis.Middlegame"),
    endgame: t("Board.Analysis.Endgame"),
  };
  return (
    <Paper withBorder p="sm" radius="sm">
      <Stack gap={6}>
        <Group justify="space-between">
          <Text size="xs" fw={700} c="dimmed" tt="uppercase">
            {t("Report.PhaseAccuracy")}
          </Text>
          <Group gap="lg">
            <Text size="xs" c="dimmed">
              {t("Common.WHITE")}
            </Text>
            <Text size="xs" c="dimmed">
              {t("Common.BLACK")}
            </Text>
          </Group>
        </Group>
        {GAME_PHASES.map((phase) => (
          <Group key={phase} gap="sm" wrap="nowrap">
            <Text size="sm" fw={600} w="6.5rem">
              {labels[phase]}
            </Text>
            <Bar value={acc[phase].white} light />
            <Bar value={acc[phase].black} light={false} />
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}
