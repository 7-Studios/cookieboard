import {
  ActionIcon,
  Box,
  Divider,
  Group,
  Overlay,
  Paper,
  ScrollArea,
  Stack,
  Table,
  Text,
  Tooltip,
} from "@mantine/core";
import { useColorScheme } from "@mantine/hooks";
import {
  IconArrowRight,
  IconArrowsSplit,
  IconArticle,
  IconArticleOff,
  IconEye,
  IconEyeOff,
  IconLayoutList,
  IconList,
  IconMinus,
  IconPlus,
} from "@tabler/icons-react";
import { INITIAL_FEN } from "chessops/fen";
import equal from "fast-deep-equal";
import { useAtom, useAtomValue } from "jotai";
import React, { memo, useContext, useEffect, useRef, useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import Comment from "@/components/common/Comment";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import {
  analysisTableViewAtom,
  currentInvisibleAtom,
  currentShowCommentsAtom,
  currentShowVariationsAtom,
  moveNotationTypeAtom,
  tableViewAtom,
} from "@/state/atoms";
import { keyMapAtom } from "@/state/keybinds";
import { notationSegments, visibleVariations } from "@/utils/reports/variations";
import { formatScore } from "@/utils/score";
import { getNodeAtPath } from "@/utils/treeReducer";
import CompleteMoveCell from "./CompleteMoveCell";
import styles from "./GameNotation.module.css";
import OpeningName from "./OpeningName";
import { makeLan } from "@/utils/chess";

function GameNotation({
  topBar,
  controls,
  analysisBoard,
}: {
  analysisBoard?: boolean;
  topBar?: boolean;
  controls?: React.ReactNode;
}) {
  const store = useContext(TreeStateContext)!;
  const currentFen = useStore(store, (s) => s.currentNode().fen);
  const copyPgn = useStore(store, (s) => s.copyPgn);
  const headers = useStore(store, (s) => s.headers);
  const rootComment = useStore(store, (s) => s.root.comment);

  const viewport = useRef<HTMLDivElement>(null);
  const targetRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (viewport.current) {
      if (currentFen === INITIAL_FEN) {
        viewport.current.scrollTo({ top: 0, behavior: "auto" });
      } else if (targetRef.current) {
        const viewportEl = viewport.current;
        const targetEl = targetRef.current;
        const viewportRect = viewportEl.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const offsetInViewport = targetRect.top - viewportRect.top + viewportEl.scrollTop;
        viewportEl.scrollTo({
          top: offsetInViewport - 65,
          behavior: "auto",
        });
      }
    }
  }, [currentFen]);

  const [invisibleValue, setInvisible] = useAtom(currentInvisibleAtom);
  const invisible = topBar && invisibleValue;
  const showComments = useAtomValue(currentShowCommentsAtom);
  const tableView = useAtomValue(analysisBoard ? analysisTableViewAtom : tableViewAtom);
  const colorScheme = useColorScheme();

  const keyMap = useAtomValue(keyMapAtom);
  useHotkeys(keyMap.TOGGLE_BLUR.keys, () => setInvisible((v) => !v));
  useHotkeys(keyMap.COPY_PGN.keys, () => copyPgn());

  return (
    <Paper withBorder flex={1} style={{ position: "relative", overflow: "hidden" }}>
      <Group h="100%" wrap="nowrap" align="stretch" gap={0}>
        {controls && (
          <>
            <ScrollArea type="never" py="md" mx="xs" style={{ flexShrink: 0 }}>
              {controls}
            </ScrollArea>
            <Divider orientation="vertical" />
          </>
        )}
        <Stack h="100%" gap={0} style={{ flex: 1, minWidth: 0 }}>
          {topBar && <NotationHeader analysisBoard={analysisBoard} />}
          <ScrollArea flex={1} offsetScrollbars scrollbars="y" viewportRef={viewport}>
            <Stack gap="xs">
              <Box>
                {invisible && (
                  <Overlay
                    backgroundOpacity={0.6}
                    color={colorScheme === "dark" ? "#1a1b1e" : undefined}
                    blur={8}
                    zIndex={2}
                  />
                )}
                {showComments && rootComment && (
                  <Box p="sm" fz="sm">
                    <Comment comment={rootComment} />
                  </Box>
                )}
                {tableView ? (
                  // Without the header, the first row would touch the rounded top edge.
                  <Box pt={topBar ? 0 : "xs"}>
                    <TableNotation targetRef={targetRef} />
                  </Box>
                ) : (
                  <Box pt="md" px="sm">
                    <RenderVariationTree targetRef={targetRef} nodePath={[]} depth={0} first />
                  </Box>
                )}
              </Box>
              <Box pb="md">
                {headers.result !== "*" && (
                  <Text ta="center">
                    {headers.result}
                    <br />
                    <Text span fs="italic">
                      {headers.result === "1/2-1/2"
                        ? "Draw"
                        : headers.result === "1-0"
                          ? "White wins"
                          : "Black wins"}
                    </Text>
                  </Text>
                )}
              </Box>
            </Stack>
          </ScrollArea>
        </Stack>
      </Group>
    </Paper>
  );
}

function NotationHeader({ analysisBoard }: { analysisBoard?: boolean }) {
  const { t } = useTranslation();
  const [invisible, setInvisible] = useAtom(currentInvisibleAtom);
  const [showComments, setShowComments] = useAtom(currentShowCommentsAtom);
  const [showVariations, setShowVariations] = useAtom(currentShowVariationsAtom);
  const [tableView, setTableView] = useAtom(analysisBoard ? analysisTableViewAtom : tableViewAtom);
  return (
    <Stack gap="xs" pt="xs">
      <Group justify="space-between" px="sm">
        <OpeningName />
        <Group gap="sm">
          <Tooltip label={invisible ? t("Notation.ShowMoves") : t("Notation.HideMoves")}>
            <ActionIcon onClick={() => setInvisible((v) => !v)}>
              {invisible ? <IconEyeOff size="1rem" /> : <IconEye size="1rem" />}
            </ActionIcon>
          </Tooltip>
          <Tooltip label={tableView ? t("Notation.NormalView") : t("Notation.TableView")}>
            <ActionIcon onClick={() => setTableView((v) => !v)}>
              {tableView ? <IconList size="1rem" /> : <IconLayoutList size="1rem" />}
            </ActionIcon>
          </Tooltip>
          <Tooltip label={showComments ? t("Notation.HideComments") : t("Notation.ShowComments")}>
            <ActionIcon onClick={() => setShowComments((v) => !v)}>
              {showComments ? <IconArticle size="1rem" /> : <IconArticleOff size="1rem" />}
            </ActionIcon>
          </Tooltip>
          <Tooltip
            label={showVariations ? t("Notation.HideVariations") : t("Notation.ShowVariations")}
          >
            <ActionIcon onClick={() => setShowVariations((v) => !v)}>
              {showVariations ? <IconArrowsSplit size="1rem" /> : <IconArrowRight size="1rem" />}
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>
      <Divider />
    </Stack>
  );
}

const RenderVariationTree = memo(
  function RenderVariationTree({
    nodePath,
    depth,
    first,
    targetRef,
  }: {
    nodePath: number[];
    depth: number;
    first?: boolean;
    targetRef: React.RefObject<HTMLSpanElement | null>;
  }) {
    const store = useContext(TreeStateContext)!;
    const showVariations = useAtomValue(currentShowVariationsAtom);
    const showComments = useAtomValue(currentShowCommentsAtom);
    const node = useStore(store, (s) => getNodeAtPath(s.root, nodePath));
    const variations = node.children;
    const report = useStore(store, (s) => s.report.active);
    const position = useStore(store, (s) => (variations.length > 1 ? s.position : null));
    const moveNotationType = useAtomValue(moveNotationTypeAtom);

    const variationNodes = showVariations
      ? visibleVariations(node, nodePath, position ?? [], report).map(
          ({ node: variation, index: variationIndex }) => {
            const newPath = [...nodePath, variationIndex];
            return (
              <React.Fragment key={variation.fen}>
                <CompleteMoveCell
                  targetRef={targetRef}
                  annotations={variation.annotations}
                  comment={variation.comment}
                  halfMoves={variation.halfMoves}
                  move={moveNotationType === "lan" ? makeLan(variation) : variation.san}
                  fen={variation.fen}
                  movePath={newPath}
                  showComments={showComments}
                  first
                />
                <RenderVariationTree targetRef={targetRef} nodePath={newPath} depth={depth + 2} />
              </React.Fragment>
            );
          },
        )
      : [];

    const mainLinePath = [...nodePath, 0];
    return (
      <>
        {variations.length > 0 && (
          <CompleteMoveCell
            targetRef={targetRef}
            annotations={variations[0].annotations}
            comment={variations[0].comment}
            halfMoves={variations[0].halfMoves}
            move={moveNotationType === "lan" ? makeLan(variations[0]) : variations[0].san}
            fen={variations[0].fen}
            movePath={mainLinePath}
            showComments={showComments}
            first={first}
          />
        )}

        <VariationCell moveNodes={variationNodes} />

        {node.children.length > 0 && (
          <RenderVariationTree targetRef={targetRef} nodePath={mainLinePath} depth={depth + 1} />
        )}
      </>
    );
  },
  (prev, next) => {
    return (
      equal(prev.nodePath, next.nodePath) && prev.depth === next.depth && prev.first === next.first
    );
  },
);

const TableNotation = memo(function TableNotation({
  targetRef,
}: {
  targetRef: React.RefObject<HTMLSpanElement | null>;
}) {
  const store = useContext(TreeStateContext)!;
  const showVariations = useAtomValue(currentShowVariationsAtom);
  const showComments = useAtomValue(currentShowCommentsAtom);
  const root = useStore(store, (s) => s.root);
  const report = useStore(store, (s) => s.report.active);
  const position = useStore(store, (s) => s.position);
  const moveNotationType = useAtomValue(moveNotationTypeAtom);
  const segments = notationSegments(root, position, report, showComments, showVariations);

  return (
    <Table
      layout="fixed"
      verticalSpacing={2}
      horizontalSpacing={4}
      withRowBorders={false}
      className={styles.pairs}
    >
      <colgroup>
        <col style={{ width: "3rem" }} />
        <col />
        <col />
      </colgroup>
      <Table.Tbody>
        {segments.map((seg, idx) => {
          if (seg.type === "comment") {
            return (
              <tr key={`comment-${idx}`}>
                <td colSpan={3}>
                  <Box pl="sm" pt="xs">
                    <Comment comment={seg.comment} />
                  </Box>
                </td>
              </tr>
            );
          }

          if (seg.type === "variations") {
            return (
              <tr key={`var-${idx}`}>
                <td colSpan={3}>
                  <Box pl="sm" pt="xs">
                    {seg.variations.map(({ node: variation, index }) => {
                      const variationPath = [...seg.parentPath, index];
                      return (
                        <Box key={variation.fen} className={styles.variationBorder} mb={4}>
                          <CompleteMoveCell
                            targetRef={targetRef}
                            annotations={variation.annotations}
                            comment={variation.comment}
                            halfMoves={variation.halfMoves}
                            move={moveNotationType === "lan" ? makeLan(variation) : variation.san}
                            fen={variation.fen}
                            movePath={variationPath}
                            showComments={showComments}
                            first
                          />
                          <RenderVariationTree
                            targetRef={targetRef}
                            nodePath={variationPath}
                            depth={1}
                          />
                        </Box>
                      );
                    })}
                  </Box>
                </td>
              </tr>
            );
          }

          return (
            <RowSegment
              key={`row-${idx}`}
              targetRef={targetRef}
              moveNumber={seg.moveNumber}
              whitePathStr={seg.whitePath.join(",")}
              blackPathStr={seg.blackPath.join(",")}
            />
          );
        })}
      </Table.Tbody>
    </Table>
  );
});

function RowSegment({
  moveNumber,
  whitePathStr,
  blackPathStr,
  targetRef,
}: {
  moveNumber: number;
  whitePathStr: string;
  blackPathStr: string;
  targetRef: React.RefObject<HTMLSpanElement | null>;
}) {
  const store = useContext(TreeStateContext)!;
  const showComments = useAtomValue(currentShowCommentsAtom);
  const whitePath = whitePathStr ? whitePathStr.split(",").map(Number) : [];
  const white = useStore(store, (s) => (whitePath.length ? s.getNode(whitePath) : null));
  const blackPath = blackPathStr ? blackPathStr.split(",").map(Number) : [];
  const black = useStore(store, (s) => (blackPath.length ? s.getNode(blackPath) : null));
  const moveNotationType = useAtomValue(moveNotationTypeAtom);
  return (
    <Table.Tr data-even={moveNumber % 2 === 0 || undefined}>
      <Table.Td className={styles.moveTableMoveNumber}>{moveNumber}</Table.Td>
      <Table.Td className={styles.moveTableCell}>
        {white ? (
          <CompleteMoveCell
            targetRef={targetRef}
            annotations={white.annotations}
            comment={white.comment}
            halfMoves={white.halfMoves}
            move={moveNotationType === "lan" ? makeLan(white) : white.san}
            fen={white.fen}
            movePath={whitePath}
            showComments={showComments}
            tableLayout
            scoreText={showComments && white.score ? formatScore(white.score.value, 1) : undefined}
          />
        ) : (
          <Text c="dimmed" style={{ padding: "5px 8px" }}>
            ...
          </Text>
        )}
      </Table.Td>
      <Table.Td className={styles.moveTableCell}>
        {black ? (
          <CompleteMoveCell
            targetRef={targetRef}
            annotations={black.annotations}
            comment={black.comment}
            halfMoves={black.halfMoves}
            move={moveNotationType === "lan" ? makeLan(black) : black.san}
            fen={black.fen}
            movePath={blackPath}
            showComments={showComments}
            tableLayout
            scoreText={showComments && black.score ? formatScore(black.score.value, 1) : undefined}
          />
        ) : null}
      </Table.Td>
    </Table.Tr>
  );
}

function VariationCell({ moveNodes }: { moveNodes: React.ReactNode[] }) {
  const [expanded, setExpanded] = useState(true);
  if (moveNodes.length === 0) return null;
  return (
    <Box className={styles.variationBorder}>
      <ActionIcon size="xs" onClick={() => setExpanded((v) => !v)}>
        {expanded ? <IconMinus size="0.5rem" /> : <IconPlus size="0.5rem" />}
      </ActionIcon>
      {expanded &&
        moveNodes.map((node, i) => (
          <Box key={i} className={styles.lineBeforeVariation}>
            {node}
          </Box>
        ))}
    </Box>
  );
}

export default memo(GameNotation);
