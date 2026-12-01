import { ActionIcon, Box, Loader, Menu, Portal, Text, Tooltip } from "@mantine/core";
import { useClickOutside } from "@mantine/hooks";
import {
  IconArrowsJoin,
  IconChevronsUp,
  IconChevronUp,
  IconCopy,
  IconFlag,
  IconX,
} from "@tabler/icons-react";
import equal from "fast-deep-equal";
import { useAtomValue } from "jotai";
import { memo, type ReactNode, type RefObject, useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { useStoreWithEqualityFn } from "zustand/traditional";
import Comment from "@/components/common/Comment";
import { useDeleteMove } from "@/hooks/useDeleteMove";
import { currentTabAtom } from "@/state/atoms";
import type { Annotation } from "@/utils/annotation";
import { hasMorePriority, stripClock } from "@/utils/chess";
import { getTabFile } from "@/utils/tabs";
import { type TreeNode, treeIterator } from "@/utils/treeReducer";
import MoveCell from "./MoveCell";
import { useMovePreview } from "./MovePreview";
import { TreeStateContext } from "./TreeStateContext";
import { findMoveClassification } from "@/utils/classification/lookup";
import { nagClassification } from "@/utils/classification/types";
import { classificationKey } from "@/utils/classification/classify";

const transpositionCache = new WeakMap<TreeNode, Map<string, number[][]>>();

function getTranspositionMap(root: TreeNode) {
  if (transpositionCache.has(root)) {
    return transpositionCache.get(root)!;
  }

  const map = new Map<string, number[][]>();
  const iterator = treeIterator(root);

  for (const item of iterator) {
    const strippedFen = stripClock(item.node.fen);
    if (!map.has(strippedFen)) {
      map.set(strippedFen, []);
    }
    map.get(strippedFen)!.push(item.position);
  }

  transpositionCache.set(root, map);
  return map;
}

function getTranspositions(fen: string, position: number[], root: TreeNode) {
  if (position.length === 0 || position.every((v) => v === 0)) return [];

  const map = getTranspositionMap(root);
  const strippedFen = stripClock(fen);

  const matchingPositions = map.get(strippedFen) || [];

  return matchingPositions.filter((targetPosition) => !hasMorePriority(position, targetPosition));
}

// Right-click menu of a move cell, with the hooks only the menu needs
function MoveMenu({
  movePath,
  opened,
  onClose,
  children,
}: {
  movePath: number[];
  opened: boolean;
  onClose: () => void;
  children: (ref: RefObject<HTMLButtonElement | null>) => ReactNode;
}) {
  const store = useContext(TreeStateContext)!;
  const deleteMove = useDeleteMove();
  const promoteVariation = useStore(store, (s) => s.promoteVariation);
  const promoteToMainline = useStore(store, (s) => s.promoteToMainline);
  const copyVariationPgn = useStore(store, (s) => s.copyVariationPgn);
  const setStart = useStore(store, (s) => s.setStart);
  const ref = useClickOutside<HTMLButtonElement>(onClose);
  const currentTab = useAtomValue(currentTabAtom);
  const tabFile = getTabFile(currentTab);

  const { t } = useTranslation();

  return (
    <Menu opened={opened} width={200}>
      <Menu.Target>{children(ref)}</Menu.Target>

      <Portal>
        <Menu.Dropdown>
          {tabFile?.metadata.type === "repertoire" && (
            <Menu.Item
              leftSection={<IconFlag size="0.875rem" />}
              onClick={() => setStart(movePath)}
            >
              {t("Menu.MarkAsStart")}
            </Menu.Item>
          )}
          <Menu.Item
            leftSection={<IconChevronsUp size="0.875rem" />}
            onClick={() => promoteToMainline(movePath)}
          >
            {t("Menu.PromoteToMainLine")}
          </Menu.Item>

          <Menu.Item
            leftSection={<IconChevronUp size="0.875rem" />}
            onClick={() => promoteVariation(movePath)}
          >
            {t("Menu.PromoteVariation")}
          </Menu.Item>

          <Menu.Item
            leftSection={<IconCopy size="0.875rem" />}
            onClick={() => copyVariationPgn(movePath)}
          >
            {t("Menu.CopyVariationPGN")}
          </Menu.Item>

          <Menu.Item
            color="red"
            leftSection={<IconX size="0.875rem" />}
            onClick={() => deleteMove(movePath)}
          >
            {t("Menu.DeleteMove")}
          </Menu.Item>
        </Menu.Dropdown>
      </Portal>
    </Menu>
  );
}

function CompleteMoveCell({
  movePath,
  halfMoves,
  move,
  fen,
  comment,
  annotations,
  showComments,
  first,
  targetRef,
  tableLayout,
  scoreText,
}: {
  halfMoves: number;
  comment: string;
  annotations: Annotation[];
  showComments: boolean;
  move?: string | null;
  fen?: string;
  first?: boolean;
  movePath: number[];
  targetRef: React.RefObject<HTMLSpanElement | null>;
  tableLayout?: boolean;
  scoreText?: string;
}) {
  const store = useContext(TreeStateContext)!;
  const isStart = useStore(store, (s) => equal(movePath, s.headers.start));

  const isCurrentVariation = useStore(store, (s) => equal(s.position, movePath));
  const transpositions = useStoreWithEqualityFn(
    store,
    (s) => (fen ? getTranspositions(fen, movePath, s.root) : []),
    (a, b) => equal(a, b),
  );
  const goToMove = useStore(store, (s) => s.goToMove);
  const reportClassification = useStore(
    store,
    (s) => findMoveClassification(s.report, halfMoves, fen)?.classification ?? null,
  );
  const { t } = useTranslation();
  const analysing = useStore(
    store,
    (s) => !!fen && s.report.livePending === classificationKey(halfMoves, fen),
  );
  // Without a report, a move's NAG (from a PGN or the engine) shows the official icon.
  const classification = reportClassification ?? nagClassification(annotations?.[0]);

  const moveNumber = Math.ceil(halfMoves / 2);
  const isWhite = halfMoves % 2 === 1;
  const hasNumber = !tableLayout && halfMoves > 0 && (first || isWhite);
  const [open, setOpen] = useState(false);
  // The menu is only mounted once it was opened, a big tree has thousands of cells
  const [menuMounted, setMenuMounted] = useState(false);
  // Hover preview for moves off the main line (variations, engine lines added).
  const preview = useMovePreview(movePath, !!fen && movePath.some((i) => i !== 0));

  const renderCell = (ref?: RefObject<HTMLButtonElement | null>) => (
    <MoveCell
      ref={ref as RefObject<HTMLButtonElement>}
      move={move!}
      annotations={annotations}
      isStart={isStart}
      isCurrentVariation={isCurrentVariation}
      classification={classification}
      onClick={() => goToMove(movePath, { sound: true })}
      onContextMenu={(e: React.MouseEvent) => {
        setMenuMounted(true);
        setOpen((v) => !v);
        e.preventDefault();
      }}
      fullWidth={tableLayout}
      rightAccessory={
        tableLayout && scoreText ? (
          <Text component="span" size="xs" c="dimmed">
            {scoreText}
          </Text>
        ) : undefined
      }
    />
  );

  return (
    <>
      <Box
        ref={isCurrentVariation ? targetRef : undefined}
        component="span"
        style={{
          display: tableLayout ? "block" : "inline-block",
          marginLeft: hasNumber ? 6 : 0,
          fontSize: "80%",
          width: tableLayout ? "100%" : undefined,
        }}
      >
        {hasNumber && `${moveNumber.toString()}${isWhite ? "." : "..."}`}
        <Box component="span" {...preview.handlers}>
          {move &&
            (menuMounted ? (
              <MoveMenu movePath={movePath} opened={open} onClose={() => setOpen(false)}>
                {renderCell}
              </MoveMenu>
            ) : (
              renderCell()
            ))}
        </Box>
        {analysing && (
          <Tooltip label={t("Report.Analysing")}>
            <Loader size={10} ml={4} color="gray" type="dots" data-live-analysing />
          </Tooltip>
        )}
        {preview.popover}
        {transpositions.length > 0 && (
          <Tooltip label="Transposition">
            <ActionIcon size="xs" onClick={() => goToMove(transpositions[0])}>
              <IconArrowsJoin size="0.875rem" />
            </ActionIcon>
          </Tooltip>
        )}
      </Box>
      {showComments && !tableLayout && comment && <Comment comment={comment} />}
    </>
  );
}

export default memo(CompleteMoveCell, (prev, next) => {
  return (
    prev.move === next.move &&
    prev.fen === next.fen &&
    prev.comment === next.comment &&
    equal(prev.annotations, next.annotations) &&
    prev.showComments === next.showComments &&
    prev.first === next.first &&
    equal(prev.movePath, next.movePath) &&
    prev.halfMoves === next.halfMoves &&
    prev.tableLayout === next.tableLayout &&
    prev.scoreText === next.scoreText
  );
});
