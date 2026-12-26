import { Alert, Group, LoadingOverlay, Paper, SegmentedControl, Stack, Text } from "@mantine/core";
import { useAtom } from "jotai";
import { useCallback, useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import type { ScoreValue } from "@/bindings";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { CLASSIFICATION_COLORS } from "@/components/icons/classification/glyphs";
import { reportTypeAtom } from "@/state/atoms";
import { winPercent } from "@/utils/classification/classify";
import { findClassifiedMove } from "@/utils/classification/lookup";
import type { Classification, ClassifiedMove } from "@/utils/classification/types";
import { positionFromFen } from "@/utils/chessops";
import { getGamePhases } from "@/utils/phase";
import { formatScore } from "@/utils/score";
import { type TreeNode, treeIteratorMainLine } from "@/utils/treeReducer";
import EvalGraph, { type EvalMarker, type PhaseLine } from "./evalGraph/EvalGraph";
import { PhaseAccuracy } from "./evalGraph/PhaseAccuracy";
import { TreeStateContext } from "./TreeStateContext";

interface EvalChartProps {
  isAnalysing: boolean;
  /** Only the graph, without the chart type switch and the accuracy per phase. */
  compact?: boolean;
  /** Called with the ply of a point picked on the graph. */
  onJump?: (ply: number) => void;
}

/** Classifications that get a dot on the graph. */
const MARKED: Classification[] = ["brilliant", "great", "miss", "mistake", "blunder", "inaccuracy"];

const NAG_TO_CLASSIFICATION: Record<string, Classification> = {
  "!!": "brilliant",
  "!": "great",
  "?!": "inaccuracy",
  "?": "mistake",
  "??": "blunder",
};

interface Point {
  node: TreeNode;
  path: number[];
  score: ScoreValue | null;
  white: number | null;
  wdl: [number, number, number] | null;
  classified: ClassifiedMove | null;
  classification: Classification | null;
}

function terminalWin(node: TreeNode): number | null {
  if (node.children.length > 0) return null;
  const [pos] = positionFromFen(node.fen);
  if (!pos) return null;
  if (pos.isCheckmate()) return pos.turn === "white" ? 0 : 100;
  if (pos.isStalemate() || pos.isInsufficientMaterial()) return 50;
  return null;
}

function EvalChart(props: EvalChartProps) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const root = useStore(store, (s) => s.root);
  const position = useStore(store, (s) => s.position);
  const goToMove = useStore(store, (s) => s.goToMove);
  const report = useStore(store, (s) => s.report.active ?? null);
  const { onJump } = props;
  const [storedType, setChartType] = useAtom(reportTypeAtom);
  const chartType = props.compact ? "CP" : storedType;

  const points = useMemo<Point[]>(() => {
    const out: Point[] = [];
    for (const { node, position: path } of treeIteratorMainLine(root)) {
      const classified =
        path.length > 0 ? findClassifiedMove(report, node.halfMoves, node.fen) : null;
      const score = node.score?.value ?? classified?.scoreAfter ?? null;
      const white = score ? winPercent(score, "white") : terminalWin(node);
      const nag = node.annotations.find((a) => NAG_TO_CLASSIFICATION[a]);
      const wdl = node.score?.wdl ?? null;
      out.push({
        node,
        path,
        score,
        white,
        wdl: wdl ? [wdl[0] / 10, wdl[1] / 10, wdl[2] / 10] : null,
        classified,
        classification: classified?.classification ?? (nag ? NAG_TO_CLASSIFICATION[nag] : null),
      });
    }
    return out;
  }, [root, report]);

  const phases = useMemo(() => {
    const boards = points
      .slice(0, -1)
      .map((p) => positionFromFen(p.node.fen)[0])
      .filter((b) => b !== null);
    return getGamePhases(boards);
  }, [points]);

  const phaseLines: PhaseLine[] = [];
  if (phases.middlegamePly !== null) {
    phaseLines.push({ index: phases.middlegamePly + 1, label: t("Board.Analysis.Middlegame") });
  }
  if (phases.endgamePly !== null) {
    phaseLines.push({ index: phases.endgamePly + 1, label: t("Board.Analysis.Endgame") });
  }

  const series = useMemo(() => {
    if (chartType === "WDL") {
      return [
        {
          id: "wdl",
          label: "WDL",
          color: "#F7F2EC",
          fill: true,
          values: points.map((p) => (p.wdl ? p.wdl[0] : null)),
          drawBand: points.map((p) => (p.wdl ? p.wdl[1] : null)),
        },
      ];
    }
    return [
      {
        id: "eval",
        label: t("Board.Analysis.Advantage"),
        color: "#F7F2EC",
        fill: true,
        values: points.map((p, i) => (i === 0 && p.white === null ? 50 : p.white)),
      },
    ];
  }, [chartType, points, t]);

  const markers: EvalMarker[] = points.flatMap((p, i) =>
    p.classification && MARKED.includes(p.classification)
      ? [{ index: i, color: CLASSIFICATION_COLORS[p.classification] }]
      : [],
  );

  // Current move: on the main line, or the branching point of a variation.
  let currentIndex = 0;
  while (currentIndex < position.length && position[currentIndex] === 0) currentIndex++;

  const onSelect = useCallback(
    (i: number) => {
      const path = points[i]?.path ?? [];
      goToMove(path, { sound: true });
      onJump?.(path.length);
    },
    [goToMove, points, onJump],
  );

  const renderTooltip = useCallback(
    (i: number) => {
      const p = points[i];
      if (!p) return null;
      const n = p.node;
      const title =
        i === 0
          ? t("Board.Analysis.Start")
          : `${Math.ceil(n.halfMoves / 2)}${n.halfMoves % 2 === 1 ? "." : "..."} ${n.san}`;
      let evalText = t("Board.Analysis.NotAnalysed");
      if (chartType === "WDL" && p.wdl) {
        evalText = `${p.wdl[0].toFixed(0)}% / ${p.wdl[1].toFixed(0)}% / ${p.wdl[2].toFixed(0)}%`;
      } else if (p.score) {
        evalText = formatScore(p.score);
      } else if (p.white !== null) {
        evalText = p.white === 50 ? "½-½" : p.white > 50 ? "1-0" : "0-1";
      }
      return (
        <Group gap={8} wrap="nowrap">
          {p.classification && <ClassificationIcon classification={p.classification} size={18} />}
          <Text size="sm" fw={700}>
            {title}
          </Text>
          <Text size="sm" c="dimmed">
            {evalText}
          </Text>
        </Group>
      );
    },
    [points, chartType, t],
  );

  if (props.compact) {
    return (
      <EvalGraph
        series={series}
        markers={markers}
        currentIndex={currentIndex}
        height={110}
        onSelect={onSelect}
        renderTooltip={renderTooltip}
      />
    );
  }

  const hasWdl = points.some((p) => p.wdl !== null);

  return (
    <Stack gap="xs">
      <Paper withBorder p="md" pos="relative">
        <LoadingOverlay visible={props.isAnalysing === true} />
        <Group justify="space-between" mb={6}>
          <SegmentedControl
            data={[
              { label: t("Board.Analysis.WinChance"), value: "CP" },
              { label: "WDL", value: "WDL" },
            ]}
            size="xs"
            value={chartType}
            onChange={(v) => setChartType(v as "CP" | "WDL")}
          />
        </Group>
        {chartType === "WDL" && !hasWdl ? (
          <Alert variant="outline" title={t("Board.Analysis.EnableWDL.Title")} mt="sm">
            {t("Board.Analysis.EnableWDL")}
          </Alert>
        ) : (
          <EvalGraph
            series={series}
            markers={chartType === "CP" ? markers : []}
            phases={phaseLines}
            currentIndex={currentIndex}
            onSelect={onSelect}
            renderTooltip={renderTooltip}
          />
        )}
      </Paper>
      {report && (
        <PhaseAccuracy
          report={report}
          middlegamePly={phases.middlegamePly}
          endgamePly={phases.endgamePly}
        />
      )}
    </Stack>
  );
}

export default EvalChart;
