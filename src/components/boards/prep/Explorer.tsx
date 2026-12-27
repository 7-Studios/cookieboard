import { ActionIcon, Loader, Tooltip, UnstyledButton } from "@mantine/core";
import {
  IconChevronLeft,
  IconChevronRight,
  IconChevronsLeft,
  IconX,
  type TablerIcon,
} from "@tabler/icons-react";
import { useSetAtom } from "jotai";
import { INITIAL_FEN } from "chessops/fen";
import { Fragment, useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import OpeningName from "@/components/common/OpeningName";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { explorerPreviewAtom } from "@/state/training";
import { tallyGames, usePositionHistory } from "@/utils/accounts/positionHistory";
import { positionReliability } from "@/utils/accounts/sample";
import { isPrefix } from "@/utils/misc";
import { getNodeAtPath, type TreeNode } from "@/utils/treeReducer";
import { MoveTable } from "./MoveTable";
import css from "./prep.module.css";

/** The moves up to `path`, each with its own path. */
function lineTo(root: TreeNode, path: number[]) {
  return path.flatMap((_, i) => {
    const at = path.slice(0, i + 1);
    const node = getNodeAtPath(root, at);
    return node?.san ? [{ node, path: at }] : [];
  });
}

/**
 * The opponent's openings on the board itself: the table plays its moves on it, and moves made
 * on the board update the table. Nothing here starts a game.
 */
export function Explorer({ memory, rivalWhite }: { memory: string; rivalWhite: boolean }) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const root = useStore(store, (s) => s.root);
  const position = useStore(store, (s) => s.position);
  const node = useStore(store, (s) => s.currentNode());
  const preview = useSetAtom(explorerPreviewAtom);
  const { history, loading } = usePositionHistory(memory, node.fen, rivalWhite);

  // Going back keeps the moves ahead in sight until another branch is taken.
  const [tip, setTip] = useState(position);
  const kept = isPrefix(position, tip) && lineTo(root, tip).length === tip.length;
  if (!kept) setTip(position);
  const line = lineTo(root, kept ? tip : position);

  useEffect(() => () => preview(null), [preview, node.fen]);

  const { goToMove, makeMove, setFen, setHeaders } = store.getState();
  const go = (path: number[]) => goToMove(path, { sound: true });
  const theirs = (node.fen.split(" ")[1] === "w") === rivalWhite;
  const games = history ? tallyGames(history.tally) : 0;
  const ahead = line[position.length];
  const custom = root.fen !== INITIAL_FEN;

  const button = (label: string, Icon: TablerIcon, onClick: () => void, disabled: boolean) => (
    <Tooltip label={label} openDelay={400}>
      <ActionIcon
        variant="subtle"
        color="gray"
        size={32}
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      >
        <Icon size={18} />
      </ActionIcon>
    </Tooltip>
  );

  return (
    <>
      <div>
        <div className={css.lineBar}>
          {position.length ? (
            <OpeningName />
          ) : (
            <span className={css.quiet}>{t(custom ? "Prep.Line.Custom" : "Prep.Line.Start")}</span>
          )}
          {button(t("Prep.Line.First"), IconChevronsLeft, () => go([]), !position.length)}
          {button(
            t("Prep.Line.Previous"),
            IconChevronLeft,
            () => go(position.slice(0, -1)),
            !position.length,
          )}
          {button(t("Prep.Line.Next"), IconChevronRight, () => ahead && go(ahead.path), !ahead)}
          {button(
            t(root.children.length ? "Prep.Line.Clear" : "Prep.Line.Reset"),
            IconX,
            () => {
              // First the moves; then a position set up by hand.
              const fen = root.children.length ? root.fen : INITIAL_FEN;
              setFen(fen);
              const { headers } = store.getState();
              setHeaders({ ...headers, fen, result: "*" });
            },
            !root.children.length && !custom,
          )}
        </div>
        {line.length > 0 && (
          <nav className={css.line} aria-label={t("Prep.Line.Label")}>
            {line.map(({ node, path }, i) => {
              const whiteMoved = node.halfMoves % 2 === 1;
              const number = Math.ceil(node.halfMoves / 2);
              return (
                <Fragment key={path.join()}>
                  {(whiteMoved || i === 0) && (
                    <span className={css.moveNumber}>{number + (whiteMoved ? "." : "...")}</span>
                  )}
                  <UnstyledButton
                    className={css.chip}
                    aria-current={path.length === position.length ? "step" : undefined}
                    data-ahead={path.length > position.length || undefined}
                    onClick={() => go(path)}
                  >
                    {node.san}
                  </UnstyledButton>
                </Fragment>
              );
            })}
          </nav>
        )}
      </div>
      {loading ? (
        <Loader size="sm" aria-label={t("Common.Loading")} />
      ) : history?.moves.length ? (
        <div>
          <div className={css.quiet} style={{ marginBottom: 8 }}>
            {t(theirs ? "Prep.Table.Theirs" : "Prep.Table.Against", { n: games })}
            {positionReliability(games) === "low" && " · " + t("Prep.Sample.Small")}
          </div>
          <MoveTable
            key={node.fen}
            history={history}
            onPick={(san) => {
              preview(null);
              makeMove({ payload: san, changeHeaders: false });
            }}
            onPoint={(uci) => preview(uci ? { fen: node.fen, uci } : null)}
          />
        </div>
      ) : (
        <div className={css.empty}>
          {t(position.length || games || custom ? "Prep.Table.Unknown" : "Prep.Table.NoSide")}
        </div>
      )}
    </>
  );
}
