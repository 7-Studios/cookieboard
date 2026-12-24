import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import { Accordion, Button, Group, Popover, Space, Stack, Text } from "@mantine/core";
import { IconPlayerPause, IconPlayerPlay, IconSettings } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useAtom, useAtomValue } from "jotai";
import { memo, startTransition, useContext, useMemo, useOptimistic } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import {
  allEnabledAtom,
  currentExpandedEnginesAtom,
  enableAllAtom,
  enginesAtom,
} from "@/state/atoms";
import { getVariationLine } from "@/utils/chess";
import { getPiecesCount, hasCaptures, isOp1, positionFromFen } from "@/utils/chessops";
import type { Engine } from "@/utils/engines";
import { PanelScroll } from "@/components/boards/BoardPanel";
import classes from "./AnalysisPanel.module.css";
import BestMoves from "./BestMoves";
import EngineSelection from "./EngineSelection";
import TablebaseInfo from "./TablebaseInfo";

/** The Engines tab: one card per engine, and the button that starts them. */
function AnalysisPanel() {
  const { t } = useTranslation();

  const store = useContext(TreeStateContext)!;
  const rootFen = useStore(store, (s) => s.root.fen);
  const headers = useStore(store, (s) => s.headers);
  const currentNodeFen = useStore(
    store,
    useShallow((s) => s.currentNode().fen),
  );
  const moves = useStore(
    store,
    useShallow((s) => getVariationLine(s.root, s.position)),
  );
  const currentNodeHalfMoves = useStore(
    store,
    useShallow((s) => s.currentNode().halfMoves),
  );

  const [engines, setEngines] = useAtom(enginesAtom);
  const [optimisticEngines, setOptimisticEngines] = useOptimistic<Engine[], Engine[]>(
    engines ?? [],
    (_, newEngines) => newEngines,
  );

  const loadedEngines = useMemo(
    () => optimisticEngines.filter((e) => e.loaded),
    [optimisticEngines],
  );

  const [, enable] = useAtom(enableAllAtom);
  const allEnabled = useAtomValue(allEnabledAtom);

  const [expanded, setExpanded] = useAtom(currentExpandedEnginesAtom);

  const [pos] = positionFromFen(currentNodeFen);

  return (
    <>
      <PanelScroll onScroll={() => document.dispatchEvent(new Event("analysis-panel-scroll"))}>
        {pos &&
          (getPiecesCount(pos) <= 7 ||
            (getPiecesCount(pos) === 8 && (hasCaptures(pos) || isOp1(pos)))) && (
            <>
              <TablebaseInfo fen={currentNodeFen} turn={pos.turn} />
              <Space h="sm" />
            </>
          )}
        <Accordion
          variant="separated"
          multiple
          chevronSize={0}
          classNames={{ item: classes.engine, control: classes.control }}
          value={expanded ?? loadedEngines.map((e) => e.id)}
          onChange={(v) => setExpanded(v)}
          styles={{
            label: {
              paddingTop: 0,
              paddingBottom: 0,
            },
            content: {
              padding: "0 6px 6px",
            },
          }}
        >
          <DragDropContext
            onDragEnd={({ destination, source }) => {
              if (destination?.index === undefined) return;
              startTransition(async () => {
                const reordered = reorderEngines(
                  optimisticEngines,
                  source.index,
                  destination!.index,
                );
                setOptimisticEngines(reordered);
                await setEngines(reordered);
              });
            }}
          >
            <Droppable droppableId="droppable" direction="vertical">
              {(provided) => (
                <div ref={provided.innerRef} {...provided.droppableProps}>
                  <Stack w="100%" gap="xs">
                    {loadedEngines.map((engine, i) => (
                      <Draggable key={engine.id} draggableId={engine.id} index={i}>
                        {(provided) => (
                          <div ref={provided.innerRef} {...provided.draggableProps}>
                            <Accordion.Item value={engine.id}>
                              <BestMoves
                                id={i}
                                engine={engine}
                                fen={rootFen}
                                currentFen={currentNodeFen}
                                moves={moves}
                                halfMoves={currentNodeHalfMoves}
                                dragHandleProps={provided.dragHandleProps}
                                orientation={headers.orientation || "white"}
                              />
                            </Accordion.Item>
                          </div>
                        )}
                      </Draggable>
                    ))}
                  </Stack>

                  {provided.placeholder}
                </div>
              )}
            </Droppable>
          </DragDropContext>
        </Accordion>
        {loadedEngines.length === 0 && (
          <Text size="sm" c="dimmed" ta="center" py="md">
            {t("Board.Engines.NoneSelected")}
          </Text>
        )}
      </PanelScroll>
      <Group grow gap="xs">
        <Button
          variant={allEnabled ? "default" : "filled"}
          disabled={loadedEngines.length === 0}
          leftSection={allEnabled ? <IconPlayerPause size={17} /> : <IconPlayerPlay size={17} />}
          onClick={() => enable(!allEnabled)}
        >
          {t(allEnabled ? "Board.Engines.Pause" : "Board.Engines.Start")}
        </Button>
        <Popover width={280} position="top-end" shadow="md">
          <Popover.Target>
            <Button variant="default" leftSection={<IconSettings size={17} />}>
              {t("Board.Engines.Settings")}
            </Button>
          </Popover.Target>
          <Popover.Dropdown>
            <Stack gap="xs">
              <EngineSelection />
              <Button component={Link} to="/engines" variant="light" fullWidth>
                {t("Board.Analysis.ManageEngines")}
              </Button>
            </Stack>
          </Popover.Dropdown>
        </Popover>
      </Group>
    </>
  );
}

function reorderEngines(
  engines: Engine[],
  sourceIndex: number,
  destinationIndex: number,
): Engine[] {
  const result = Array.from(engines);
  const loaded = result.filter((e) => e.loaded);
  const [removed] = loaded.splice(sourceIndex, 1);
  loaded.splice(destinationIndex, 0, removed);

  result.forEach((e, i) => {
    if (e.loaded) {
      result[i] = loaded.shift()!;
    }
  });

  return result;
}

export default memo(AnalysisPanel);
