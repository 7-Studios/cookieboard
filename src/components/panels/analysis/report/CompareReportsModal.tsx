import { Badge, Group, Loader, Modal, Paper, ScrollArea, Stack, Table, Text } from "@mantine/core";
import cx from "clsx";
import dayjs from "dayjs";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import EvalGraph from "@/components/common/evalGraph/EvalGraph";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { winPercent } from "@/utils/classification/classify";
import type { Classification, ClassifiedMove } from "@/utils/classification/types";
import { formatGoMode, type GameReport, type ReportListEntry } from "@/utils/reports/format";
import { loadReport } from "@/utils/reports/storage";
import { AccuracyTiles } from "./ReportSummary";
import classes from "./report.module.css";

// Engine noise can show a small drop even for the engine's own move; hide it there.
const NO_LOSS = new Set<Classification>(["brilliant", "great", "best", "book"]);

function ClassCell({ move }: { move: ClassifiedMove | undefined }) {
  const { t } = useTranslation();
  if (!move?.classification) return <Text c="dimmed">–</Text>;
  return (
    <span className={classes.compareCell}>
      <ClassificationIcon classification={move.classification} size={18} />
      <Text size="sm">{t(`Classification.${move.classification}`)}</Text>
      {move.loss !== null && move.loss >= 0.05 && !NO_LOSS.has(move.classification) && (
        <Text size="xs" c="dimmed">
          −{move.loss.toFixed(1)}%
        </Text>
      )}
    </span>
  );
}

/** White's win% after each ply (index 0 = initial position). */
function whiteCurve(report: GameReport): (number | null)[] {
  const start = report.analysis[0]?.best[0]?.score.value;
  return [
    start ? winPercent(start, "white") : 50,
    ...report.classified.map((m) =>
      m.winAfter === null ? null : m.color === "white" ? m.winAfter : 100 - m.winAfter,
    ),
  ];
}

function ReportHeader({ report }: { report: GameReport }) {
  const { t } = useTranslation();
  return (
    <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
      <div>
        <Text fw={700} truncate>
          {report.engine.name}
        </Text>
        <Text size="xs" c="dimmed">
          {formatGoMode(report.goMode, report.options?.adaptive, t)} ·{" "}
          {dayjs(report.createdAt).format("DD/MM/YYYY HH:mm")}
        </Text>
      </div>
      <AccuracyTiles
        white={report.summary.white.accuracy}
        black={report.summary.black.accuracy}
        whiteName={t("Common.WHITE")}
        blackName={t("Common.BLACK")}
      />
    </Stack>
  );
}

/** Side-by-side comparison of two saved reports of the same game. */
export function CompareReportsView({ left, right }: { left: GameReport; right: GameReport }) {
  const { t } = useTranslation();
  const plies = Math.max(left.classified.length, right.classified.length);
  const rows = Array.from({ length: plies }, (_, i) => ({
    l: left.classified[i],
    r: right.classified[i],
  }));
  const divergences = rows.filter((row) => row.l?.classification !== row.r?.classification).length;

  return (
    <Stack>
      <Group align="stretch" wrap="nowrap">
        <ReportHeader report={left} />
        <ReportHeader report={right} />
      </Group>
      <Paper withBorder p="sm" radius="sm">
        <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={6}>
          {t("Report.EvalCompare")}
        </Text>
        <EvalGraph
          height={120}
          legend
          series={[
            { id: "left", label: left.engine.name, color: "#DCA574", values: whiteCurve(left) },
            { id: "right", label: right.engine.name, color: "#82AFCB", values: whiteCurve(right) },
          ]}
          renderTooltip={(i) => {
            if (i === 0) return <Text size="sm">{t("Board.Analysis.Start")}</Text>;
            const l = left.classified[i - 1];
            const r = right.classified[i - 1];
            const m = l ?? r;
            return (
              <Stack gap={2}>
                <Text size="sm" fw={700}>
                  {Math.ceil(m.halfMoves / 2)}
                  {m.color === "white" ? ". " : "... "}
                  {m.san}
                </Text>
                <ClassCell move={l} />
                <ClassCell move={r} />
              </Stack>
            );
          }}
        />
      </Paper>
      <Group gap="xs">
        <Badge variant="light">{t("Report.Divergences", { count: divergences })}</Badge>
      </Group>
      <ScrollArea.Autosize mah="55vh">
        <Table stickyHeader highlightOnHover verticalSpacing={4}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("Report.Move")}</Table.Th>
              <Table.Th>{left.engine.name}</Table.Th>
              <Table.Th>{right.engine.name}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map(({ l, r }, i) => {
              const m = l ?? r;
              const number = Math.ceil(m.halfMoves / 2);
              return (
                <Table.Tr
                  key={i}
                  className={cx(classes.compareRow, {
                    [classes.diverge]: l?.classification !== r?.classification,
                  })}
                >
                  <Table.Td>
                    <Text size="sm" fw={600}>
                      {number}
                      {m.color === "white" ? ". " : "... "}
                      {m.san}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <ClassCell move={l} />
                  </Table.Td>
                  <Table.Td>
                    <ClassCell move={r} />
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </ScrollArea.Autosize>
    </Stack>
  );
}

export default function CompareReportsModal({
  left,
  right,
  onClose,
}: {
  left: ReportListEntry;
  right: ReportListEntry;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { data, error } = useSWR(["compare-reports", left.id, right.id], () =>
    Promise.all([loadReport(left.gameHash, left.id), loadReport(right.gameHash, right.id)]),
  );

  return (
    <Modal opened onClose={onClose} size="xl" title={t("Report.CompareTitle")}>
      {error ? (
        <Text c="red">{String(error)}</Text>
      ) : !data ? (
        <Loader />
      ) : (
        <CompareReportsView left={data[0]} right={data[1]} />
      )}
    </Modal>
  );
}
