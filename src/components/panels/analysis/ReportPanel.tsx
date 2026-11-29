import { Paper, ScrollArea, Stack, Text } from "@mantine/core";
import { IconZoomCheck } from "@tabler/icons-react";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { commands } from "@/bindings";
import EvalChart from "@/components/common/EvalChart";
import ProgressButton from "@/components/common/ProgressButton";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { activeTabAtom, currentReportModalOpenAtom } from "@/state/atoms";
import { getGameStats, getMainLine } from "@/utils/chess";
import { gameHash } from "@/utils/reports/format";
import { listReports, loadReport } from "@/utils/reports/storage";
import ReportModal from "./ReportModal";
import { AccuracyTiles, ReportSummary } from "./report/ReportSummary";
import { SavedReports } from "./report/SavedReports";

function ReportPanel() {
  const { t } = useTranslation();

  const activeTab = useAtomValue(activeTabAtom);

  const store = useContext(TreeStateContext)!;
  const root = useStore(store, (s) => s.root);
  const [reportingMode, setReportingMode] = useAtom(currentReportModalOpenAtom);

  const inProgress = useStore(store, (s) => s.report.inProgress);
  const setInProgress = useStore(store, (s) => s.setReportInProgress);

  const stats = useMemo(() => getGameStats(root), [root]);
  const activeReport = useStore(store, (s) => s.report.active ?? null);
  const setActiveReport = useStore(store, (s) => s.setActiveReport);
  const mainLine = useMemo(() => getMainLine(root), [root]);
  const [currentHash, setCurrentHash] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    gameHash(root.fen, mainLine).then((h) => {
      if (!cancelled) setCurrentHash(h);
    });
    return () => {
      cancelled = true;
    };
  }, [root.fen, mainLine]);

  // Reopen the game's latest saved report, unless the user closed it for this game.
  const autoOpened = useRef<string | null>(null);
  useEffect(() => {
    if (!currentHash || activeReport || autoOpened.current === currentHash) return;
    autoOpened.current = currentHash;
    let cancelled = false;
    listReports(currentHash)
      .then(async (reports) => {
        const latest = reports[0];
        if (!latest || cancelled) return;
        const report = await loadReport(latest.gameHash, latest.id);
        if (!cancelled) setActiveReport(report);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentHash, activeReport, setActiveReport]);

  const handleCancel = useCallback(() => {
    commands.cancelAnalysis(`report_${activeTab}`);
  }, [activeTab]);

  const openReportingMode = useCallback(() => {
    setReportingMode(true);
  }, [setReportingMode]);

  const closeReportingMode = useCallback(() => {
    setReportingMode(false);
  }, [setReportingMode]);

  return (
    <ScrollArea offsetScrollbars>
      <ReportModal
        tab={activeTab!}
        initialFen={root.fen}
        moves={mainLine}
        reportingMode={reportingMode}
        closeReportingMode={closeReportingMode}
        setInProgress={setInProgress}
      />
      <Stack mb="lg" gap="0.4rem" mr="xs">
        <ProgressButton
          id={`report_${activeTab}`}
          redoable
          disabled={root.children.length === 0}
          leftIcon={<IconZoomCheck size="0.875rem" />}
          onClick={openReportingMode}
          onCancel={handleCancel}
          initInstalled={false}
          labels={{
            action: t("Board.Analysis.GenerateReport"),
            completed: t("Board.Analysis.ReportGenerated"),
            inProgress: t("Board.Analysis.GeneratingReport"),
          }}
          inProgress={inProgress}
          setInProgress={setInProgress}
        />

        {activeReport && (
          <ReportSummary report={activeReport} onClose={() => setActiveReport(null)} />
        )}

        {!activeReport && stats.whiteAccuracy > 0 && stats.blackAccuracy > 0 && (
          <Paper withBorder p="md">
            <AccuracyTiles
              white={stats.whiteAccuracy}
              black={stats.blackAccuracy}
              whiteName={t("Common.WHITE")}
              blackName={t("Common.BLACK")}
              whiteAcpl={stats.whiteCPL}
              blackAcpl={stats.blackCPL}
            />
          </Paper>
        )}

        {!activeReport && (
          <Text size="sm" c="dimmed" ta="center">
            {t("Report.GenerateHint")}
          </Text>
        )}

        <Paper withBorder p="md">
          <EvalChart isAnalysing={inProgress} startAnalysis={openReportingMode} />
        </Paper>

        <SavedReports
          gameHash={currentHash}
          activeId={activeReport?.id ?? null}
          onOpen={setActiveReport}
          onDeleted={(id) => {
            if (activeReport?.id === id) setActiveReport(null);
          }}
        />
      </Stack>
    </ScrollArea>
  );
}

export default ReportPanel;
