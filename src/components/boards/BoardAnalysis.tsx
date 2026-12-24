import { ActionIcon, Group, Menu, Portal, SegmentedControl, Text } from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import {
  IconArrowLeft,
  IconDots,
  IconInfoCircle,
  IconNotes,
  IconTerminal2,
} from "@tabler/icons-react";
import { useLoaderData } from "@tanstack/react-router";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useContext, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import {
  allEnabledAtom,
  autoSaveAtom,
  currentBoardEditingAtom,
  currentPracticeTabAtom,
  currentReportModalOpenAtom,
  currentTabAtom,
  currentTabSelectedAtom,
  enableAllAtom,
  enginesAtom,
  isCompactLayoutAtom,
  practiceStateAtom,
  tabsAtom,
} from "@/state/atoms";
import { keyMapAtom } from "@/state/keybinds";
import { defaultPGN } from "@/utils/chess";
import { getTabFile, saveToFile } from "@/utils/tabs";
import DetachedEval from "../common/DetachedEval";
import GameNotation from "../common/GameNotation";
import MoveControls from "../common/MoveControls";
import { TreeStateContext } from "../common/TreeStateContext";
import { useAutoOpenReport } from "../panels/analysis/report/useAutoOpenReport";
import { useLiveClassification } from "@/components/panels/analysis/report/useLiveClassification";
import AnalysisPanel from "../panels/analysis/AnalysisPanel";
import LogsPanel from "../panels/analysis/LogsPanel";
import ReportPanel from "../panels/analysis/ReportPanel";
import AnnotationPanel from "../panels/annotation/AnnotationPanel";
import DatabasePanel from "../panels/database/DatabasePanel";
import InfoPanel from "../panels/info/InfoPanel";
import PracticePanel from "../panels/practice/PracticePanel";
import Board from "./Board";
import BoardControls, { SnapshotMenuItem } from "./BoardControls";
import { BoardPanel, PanelContent, PanelMoves } from "./BoardPanel";
import AnalysisPositionEditor from "./AnalysisPositionEditor";
import EvalListener from "./EvalListener";

function BoardAnalysis() {
  const editing = useAtomValue(currentBoardEditingAtom);
  return editing ? <AnalysisPositionEditor /> : <AnalysisWorkspace />;
}

function AnalysisWorkspace() {
  const { t } = useTranslation();

  const setEditingMode = useSetAtom(currentBoardEditingAtom);
  const toggleEditingMode = useCallback(
    (value?: boolean) => {
      setEditingMode((current) => value ?? !current);
    },
    [setEditingMode],
  );
  const [currentTab, setCurrentTab] = useAtom(currentTabAtom);
  const setTabs = useSetAtom(tabsAtom);
  const tabFile = getTabFile(currentTab);
  const hasPersistentOrigin = currentTab?.gameOrigin.kind !== "none";
  const autoSave = useAtomValue(autoSaveAtom);
  const { documentDir } = useLoaderData({ from: "/" });
  const boardRef = useRef(null);

  const store = useContext(TreeStateContext)!;
  useAutoOpenReport();
  useLiveClassification();

  const dirty = useStore(store, (s) => s.dirty);

  const reset = useStore(store, (s) => s.reset);
  const clearShapes = useStore(store, (s) => s.clearShapes);
  const setAnnotation = useStore(store, (s) => s.setAnnotation);

  const saveFile = useCallback(async () => {
    saveToFile({
      dir: documentDir,
      setTabs,
      tab: currentTab,
      store,
    });
  }, [setTabs, currentTab, documentDir, store]);
  const userSaveFile = useCallback(async () => {
    saveToFile({
      dir: documentDir,
      setTabs,
      tab: currentTab,
      store,
      isUserSave: true,
    });
  }, [setTabs, currentTab, documentDir, store]);
  useEffect(() => {
    if (hasPersistentOrigin && autoSave && dirty) {
      saveFile();
    }
  }, [hasPersistentOrigin, saveFile, autoSave, dirty]);

  const addGame = useCallback(() => {
    if (!tabFile) return;
    setCurrentTab((prev) => {
      if (prev.gameOrigin.kind !== "file" && prev.gameOrigin.kind !== "temp_file") {
        return prev;
      }
      return {
        ...prev,
        gameOrigin: {
          ...prev.gameOrigin,
          gameNumber: prev.gameOrigin.file.numGames,
          file: {
            ...prev.gameOrigin.file,
            numGames: prev.gameOrigin.file.numGames + 1,
          },
        },
      };
    });
    reset();
    writeTextFile(tabFile.path, `\n\n${defaultPGN()}\n\n`, {
      append: true,
    });
  }, [setCurrentTab, reset, tabFile]);

  const [, enable] = useAtom(enableAllAtom);
  const allEnabled = useAtomValue(allEnabledAtom);

  const keyMap = useAtomValue(keyMapAtom);

  const [currentTabSelected, setCurrentTabSelected] = useAtom(currentTabSelectedAtom);
  const [, setReportModalOpen] = useAtom(currentReportModalOpenAtom);
  const practiceTabSelected = useAtomValue(currentPracticeTabAtom);
  const isRepertoire = tabFile?.metadata.type === "repertoire";
  const practicing = currentTabSelected === "practice" && practiceTabSelected === "train";
  const practiceState = useAtomValue(practiceStateAtom);
  const isPracticeRating = practicing && practiceState.phase === "correct";

  const setPracticePath = useStore(store, (s) => s.setPracticePath);
  useEffect(() => {
    if (!practicing) {
      setPracticePath(null);
    }
  }, [practicing, setPracticePath]);

  useHotkeys([
    [keyMap.SAVE_FILE.keys, () => userSaveFile()],
    [keyMap.CLEAR_SHAPES.keys, () => clearShapes()],
  ]);
  useHotkeys([
    [keyMap.ANNOTATION_BRILLIANT.keys, () => !isPracticeRating && setAnnotation("!!")],
    [keyMap.ANNOTATION_GOOD.keys, () => !isPracticeRating && setAnnotation("!")],
    [keyMap.ANNOTATION_INTERESTING.keys, () => !isPracticeRating && setAnnotation("!?")],
    [keyMap.ANNOTATION_DUBIOUS.keys, () => !isPracticeRating && setAnnotation("?!")],
    [keyMap.ANNOTATION_MISTAKE.keys, () => !isPracticeRating && setAnnotation("?")],
    [keyMap.ANNOTATION_BLUNDER.keys, () => !isPracticeRating && setAnnotation("??")],
    [
      keyMap.PRACTICE_TAB.keys,
      () => {
        if (isRepertoire) setCurrentTabSelected("practice");
      },
    ],
    [keyMap.ANALYSIS_TAB.keys, () => setCurrentTabSelected("engines")],
    [
      keyMap.GENERATE_REPORT.keys,
      (e) => {
        setCurrentTabSelected("review");
        setReportModalOpen(true);
        e.preventDefault();
      },
    ],
    [keyMap.DATABASE_TAB.keys, () => setCurrentTabSelected("database")],
    [keyMap.ANNOTATE_TAB.keys, () => setCurrentTabSelected("annotate")],
    [keyMap.INFO_TAB.keys, () => setCurrentTabSelected("info")],
    [
      keyMap.TOGGLE_ALL_ENGINES.keys,
      (e) => {
        enable(!allEnabled);
        e.preventDefault();
      },
    ],
  ]);

  const isCompact = useAtomValue(isCompactLayoutAtom);

  const report = useStore(store, (s) => s.report.active);
  const isGame = useStore(
    store,
    (s) => s.root.children.length > 0 && !!s.headers.white && !!s.headers.black,
  );
  const hasLogs = (useAtomValue(enginesAtom) ?? []).some((e) => e.loaded && e.type === "local");
  // "auto" is resolved here, once it is known whether the board holds a game.
  const panel =
    currentTabSelected === "auto" ? (isGame || report ? "review" : "engines") : currentTabSelected;

  const mainTabs = [
    ...(isCompact ? [{ value: "moves", label: t("Board.Tabs.Moves") }] : []),
    ...(isRepertoire ? [{ value: "practice", label: t("Board.Tabs.Practice") }] : []),
    { value: "review", label: t("Board.Tabs.Review") },
    { value: "engines", label: t("Board.Tabs.Engines") },
    { value: "database", label: t("Board.Tabs.Explore") },
  ];
  const extraTitles: Record<string, string> = {
    annotate: t("Board.Menu.Notes"),
    info: t("Board.Menu.Info"),
    logs: t("Board.Menu.Logs"),
  };
  const extra = extraTitles[panel];
  // Where the back button of an extra view goes.
  const lastMain = useRef("auto");
  useEffect(() => {
    if (!extra) lastMain.current = panel;
  }, [extra, panel]);

  const moves = (
    <PanelMoves>
      <DetachedEval />
      <GameNotation analysisBoard topBar />
      <MoveControls />
    </PanelMoves>
  );

  return (
    <>
      <EvalListener />
      <Portal target="#left" style={{ height: "100%" }}>
        <Board
          analysisBoard
          practicing={practicing}
          editingMode={false}
          boardRef={boardRef}
          controls={
            <BoardControls
              editingMode={false}
              toggleEditingMode={toggleEditingMode}
              dirty={dirty}
              saveFile={userSaveFile}
            />
          }
        />
      </Portal>
      <Portal target="#topRight" style={{ height: "100%" }}>
        <BoardPanel>
          <Group gap="xs" wrap="nowrap">
            {extra ? (
              <Group gap="xs" flex={1} wrap="nowrap" mih={38}>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label={t("Common.Back")}
                  onClick={() => setCurrentTabSelected(lastMain.current)}
                >
                  <IconArrowLeft size={18} />
                </ActionIcon>
                <Text fw={600}>{extra}</Text>
              </Group>
            ) : (
              <SegmentedControl
                flex={1}
                value={panel}
                onChange={setCurrentTabSelected}
                data={mainTabs}
              />
            )}
            <Menu position="bottom-end" width={220}>
              <Menu.Target>
                <ActionIcon variant="default" size={38} radius="xl" aria-label={t("Board.Menu")}>
                  <IconDots size={18} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  leftSection={<IconNotes size={16} />}
                  onClick={() => setCurrentTabSelected("annotate")}
                >
                  {extraTitles.annotate}
                </Menu.Item>
                <Menu.Item
                  leftSection={<IconInfoCircle size={16} />}
                  onClick={() => setCurrentTabSelected("info")}
                >
                  {extraTitles.info}
                </Menu.Item>
                <SnapshotMenuItem />
                <Menu.Item
                  leftSection={<IconTerminal2 size={16} />}
                  disabled={!hasLogs}
                  onClick={() => setCurrentTabSelected("logs")}
                >
                  {extraTitles.logs}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
          {panel !== "moves" && (
            <PanelContent
              fill={panel !== "review" && panel !== "engines"}
              only={isCompact || panel === "logs"}
            >
              {panel === "practice" && <PracticePanel />}
              {panel === "review" && <ReportPanel />}
              {panel === "engines" && <AnalysisPanel />}
              {panel === "database" && <DatabasePanel />}
              {panel === "annotate" && <AnnotationPanel />}
              {panel === "info" && <InfoPanel addGame={addGame} />}
              {panel === "logs" && <LogsPanel />}
            </PanelContent>
          )}
          {(isCompact ? panel === "moves" : panel !== "logs") && moves}
        </BoardPanel>
      </Portal>
    </>
  );
}

export default BoardAnalysis;
