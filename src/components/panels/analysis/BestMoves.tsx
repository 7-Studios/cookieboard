import {
  Accordion,
  ActionIcon,
  Box,
  Code,
  Collapse,
  Group,
  Menu,
  Progress,
  Skeleton,
  Stack,
  Table,
  Text,
  Tooltip,
  useMantineTheme,
} from "@mantine/core";
import { useToggle } from "@mantine/hooks";
import {
  IconDots,
  IconGripVertical,
  IconPinned,
  IconPinnedOff,
  IconPlayerPause,
  IconPlayerPlay,
  IconSettings,
  IconTargetArrow,
} from "@tabler/icons-react";
import equal from "fast-deep-equal";
import { useAtom, useAtomValue } from "jotai";
import { memo, startTransition, useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { BestMoves } from "@/bindings";
import {
  activeTabAtom,
  currentDetachedEngineAtom,
  currentThreatAtom,
  engineMovesFamily,
  engineProgressFamily,
  enginesAtom,
  tabEngineSettingsFamily,
} from "@/state/atoms";
import { chessopsError, positionFromFen } from "@/utils/chessops";
import { type Engine, engineSearchPosition } from "@/utils/engines";
import { formatNodes } from "@/utils/format";
import { formatScore } from "@/utils/score";
import AnalysisRow from "./AnalysisRow";
import ScoreBubble from "./ScoreBubble";
import classes from "./BestMoves.module.css";
import EngineSettingsForm, { type Settings } from "./EngineSettingsForm";

export const arrowColors = [
  { strong: "blue", pale: "paleBlue" },
  { strong: "green", pale: "paleGreen" },
  { strong: "red", pale: "paleRed" },
  { strong: "yellow", pale: "yellow" }, // there's no paleYellow in chessground
];

interface BestMovesProps {
  id: number;
  engine: Engine;
  fen: string;
  currentFen: string;
  moves: string[];
  halfMoves: number;
  dragHandleProps: any;
  orientation: "white" | "black";
}

function BestMovesComponent({
  id,
  engine,
  fen,
  currentFen,
  moves,
  halfMoves,
  dragHandleProps,
  orientation,
}: BestMovesProps) {
  const { t } = useTranslation();

  const activeTab = useAtomValue(activeTabAtom);
  const ev = useAtomValue(engineMovesFamily({ engine: engine.id, tab: activeTab! }));
  const progress = useAtomValue(engineProgressFamily({ engine: engine.id, tab: activeTab! }));
  const [, setEngines] = useAtom(enginesAtom);
  const [settings, setSettings2] = useAtom(
    tabEngineSettingsFamily({
      engineId: engine.id,
      defaultSettings: engine.settings ?? undefined,
      defaultGo: engine.go ?? undefined,
      tab: activeTab!,
    }),
  );

  useEffect(() => {
    if (settings.synced) {
      setSettings2((prev) => ({
        ...prev,
        go: engine.go || prev.go,
        settings: engine.settings || prev.settings,
      }));
    }
  }, [engine.settings, engine.go, settings.synced, setSettings2]);

  const setSettings = useCallback(
    (fn: (prev: Settings) => Settings) => {
      const newSettings = fn(settings);
      setSettings2(newSettings);
      if (newSettings.synced) {
        setEngines(async (prev) =>
          (await prev).map((o) =>
            o.id === engine.id ? { ...o, settings: newSettings.settings, go: newSettings.go } : o,
          ),
        );
      }
    },
    [engine, settings, setSettings2, setEngines],
  );

  const [settingsOn, toggleSettingsOn] = useToggle();
  const [threat, setThreat] = useAtom(currentThreatAtom);
  const [detachedEngineId, setDetachedEngineId] = useAtom(currentDetachedEngineAtom);
  const isDetached = detachedEngineId === engine.id;
  const theme = useMantineTheme();

  const [pos, error] = positionFromFen(currentFen);
  const isGameOver = pos?.isEnd() ?? false;
  const search = engineSearchPosition(fen, moves, pos, threat);
  const engineVariations = ev.get(search.key);

  return (
    <>
      <Box style={{ display: "flex", alignItems: "center" }}>
        <Stack gap={0} py="xs">
          <ActionIcon
            size="md"
            variant={settings.enabled ? "filled" : "subtle"}
            color={id < 4 ? arrowColors[id].strong : theme.primaryColor}
            onClick={() => {
              setSettings((prev) => ({ ...prev, enabled: !prev.enabled }));
            }}
            ml={12}
          >
            {settings.enabled ? <IconPlayerPause size="1rem" /> : <IconPlayerPlay size="1rem" />}
          </ActionIcon>
        </Stack>
        <Accordion.Control>
          <EngineTop
            name={engine.name}
            engineVariations={engineVariations}
            isGameOver={isGameOver}
            enabled={settings.enabled}
            progress={progress}
            error={error}
          />
        </Accordion.Control>
        <Group gap={0} wrap="nowrap" pr={6}>
          {threat && (
            <Tooltip label={t("Board.Engines.HideThreat")}>
              <ActionIcon
                variant="subtle"
                color="red"
                aria-label={t("Board.Engines.HideThreat")}
                onClick={() => setThreat(false)}
              >
                <IconTargetArrow size={17} />
              </ActionIcon>
            </Tooltip>
          )}
          <Menu position="bottom-end">
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" aria-label={t("Board.Engines.Options")}>
                <IconDots size={17} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<IconTargetArrow size={16} />}
                disabled={!settings.enabled}
                onClick={() => setThreat(!threat)}
              >
                {t(threat ? "Board.Engines.HideThreat" : "Board.Engines.ShowThreat")}
              </Menu.Item>
              <Menu.Item
                leftSection={isDetached ? <IconPinnedOff size={16} /> : <IconPinned size={16} />}
                onClick={() =>
                  startTransition(() => {
                    setDetachedEngineId(isDetached ? null : engine.id);
                  })
                }
              >
                {t(isDetached ? "Board.Engines.Unpin" : "Board.Engines.Pin")}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconSettings size={16} />}
                onClick={() => toggleSettingsOn()}
              >
                {t("Board.Engines.Settings")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <ActionIcon
            variant="subtle"
            color="gray"
            style={{ cursor: "grab" }}
            {...dragHandleProps}
            aria-label={t("Board.Engines.Reorder")}
          >
            <IconGripVertical size={16} />
          </ActionIcon>
        </Group>
      </Box>
      <Collapse expanded={settingsOn} px={30} pb={15}>
        <EngineSettingsForm
          engine={engine}
          settings={settings}
          setSettings={setSettings}
          color={id < 4 ? arrowColors[id].strong : theme.primaryColor}
          remote={engine.type !== "local"}
        />
      </Collapse>

      <Progress
        value={isGameOver ? 0 : progress}
        animated={progress < 100 && settings.enabled && !isGameOver}
        size={2}
        bg="transparent"
        striped={progress < 100 && !settings.enabled}
        color={id < 4 ? arrowColors[id].strong : theme.primaryColor}
      />
      <Accordion.Panel pos="relative">
        <Table withRowBorders={false} verticalSpacing={2}>
          <Table.Tbody>
            {error && (
              <Table.Tr>
                <Table.Td>
                  <Text ta="center" my="lg">
                    {t("Errors.InvalidPosition")}: {t(chessopsError(error))}
                  </Text>
                </Table.Td>
              </Table.Tr>
            )}
            {isGameOver && (
              <Table.Tr>
                <Table.Td>
                  <Text ta="center" my="lg">
                    {t("Board.Analysis.GameOver")}
                  </Text>
                </Table.Td>
              </Table.Tr>
            )}
            {engineVariations && engineVariations.length === 0 && !isGameOver && (
              <Table.Tr>
                <Table.Td>
                  <Text ta="center" my="lg">
                    {t("Board.Analysis.None")}
                  </Text>
                </Table.Td>
              </Table.Tr>
            )}
            {!isGameOver &&
              !error &&
              !engineVariations &&
              (settings.enabled ? (
                [...Array(settings.settings.find((s) => s.name === "MultiPV")?.value ?? 1)].map(
                  (_, i) => (
                    <Table.Tr key={i}>
                      <Table.Td>
                        <Skeleton height={35} radius="xl" p={5} />
                      </Table.Td>
                    </Table.Tr>
                  ),
                )
              ) : (
                <Table.Tr>
                  <Table.Td>
                    <Text ta="center" my="lg">
                      {t("Board.Analysis.InactiveEngine")}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ))}
            {!isGameOver &&
              !error &&
              engineVariations &&
              engineVariations.map((engineVariation, index) => {
                return (
                  <AnalysisRow
                    key={index}
                    single={engineVariations.length === 1}
                    engine={engine.name}
                    moves={engineVariation.sanMoves}
                    score={engineVariation.score}
                    halfMoves={halfMoves}
                    threat={search.threat}
                    fen={search.threat ? search.fen : currentFen}
                    orientation={orientation}
                  />
                );
              })}
          </Table.Tbody>
        </Table>
      </Accordion.Panel>
    </>
  );
}

function EngineTop({
  name,
  engineVariations,
  isGameOver,
  enabled,
  progress,
  error,
}: {
  name: string;
  engineVariations: BestMoves[] | undefined;
  isGameOver: boolean;
  enabled: boolean;
  progress: number;
  error: any;
}) {
  const { t } = useTranslation();
  const isComputed = engineVariations && engineVariations.length > 0;
  const depth = isComputed ? engineVariations[0].depth : 0;
  const nodes = isComputed ? formatNodes(engineVariations[0].nodes, 2) : 0;
  const nps = isComputed ? formatNodes(engineVariations[0].nps, 1) : 0;

  const running = enabled && !isGameOver && !error;

  return (
    <Group justify="space-between" wrap="nowrap">
      <Group align="baseline" wrap="nowrap" gap="xs" miw={0}>
        <Text fw={600} fz="md" truncate>
          {name}
        </Text>
        {running && !engineVariations && (
          <Text fz="xs" c="dimmed">
            {t("Common.Loading")}
          </Text>
        )}
        {!isGameOver && isComputed && (
          <Tooltip
            label={t("Board.Engines.Speed", { nodes, nps })}
            disabled={!running}
            openDelay={300}
          >
            <Text fz="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
              {t("Board.Engines.Depth", { depth })}
              {running && progress < 100 ? ` · ${nps}n/s` : ""}
            </Text>
          </Tooltip>
        )}
      </Group>
      {!isGameOver && isComputed && <ScoreBubble size="md" score={engineVariations[0].score} />}
    </Group>
  );
}

export default memo(BestMovesComponent, (prev, next) => {
  return (
    prev.id === next.id &&
    prev.engine === next.engine &&
    prev.fen === next.fen &&
    prev.currentFen === next.currentFen &&
    equal(prev.moves, next.moves) &&
    prev.halfMoves === next.halfMoves &&
    prev.orientation === next.orientation
  );
});
