import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Paper,
  Portal,
  SegmentedControl,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconArrowsExchange,
  IconChess,
  IconEraser,
  IconPhotoPlus,
  IconPointer,
  IconTrash,
  IconZoomCheck,
} from "@tabler/icons-react";
import { COLORS, ROLES, type Color, type Piece as ChessPiece } from "chessops";
import { EMPTY_FEN, INITIAL_FEN, makeFen, parseFen } from "chessops/fen";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useContext, useRef, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { Chessground } from "@/chessground/Chessground";
import {
  activeTabAtom,
  currentAnalysisTabAtom,
  currentBoardEditingAtom,
  currentPositionDraftAtom,
  currentTabAtom,
  currentTabSelectedAtom,
  is3dAtom,
  isCompactLayoutAtom,
  pieceSetAtom,
  requestPositionAnalysisAtom,
  tabsAtom,
} from "@/state/atoms";
import { chessopsError, positionFromFen } from "@/utils/chessops";
import {
  castleRook,
  changeTurn,
  editBoard,
  editorSquare,
  imagePosition,
  putPiece,
  rotateImagePosition,
  startDraft,
  stepDraft,
  updateDraft,
} from "@/utils/positionEditor";
import { createTab } from "@/utils/tabs";
import { defaultTree } from "@/utils/treeReducer";
import Piece from "../common/Piece";
import PositionImageImport from "./PositionImageImport";
import { TreeStateContext } from "../common/TreeStateContext";
import FenSearch from "../panels/info/FenSearch";
import css from "./AnalysisPositionEditor.module.css";

type Tool = "move" | "erase" | ChessPiece;

export default function AnalysisPositionEditor() {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const tab = useAtomValue(currentTabAtom)!;
  const compact = useAtomValue(isCompactLayoutAtom);
  const pieceSet = useAtomValue(pieceSetAtom);
  const is3d = useAtomValue(is3dAtom);
  const centerNeo = !is3d && pieceSet === "pack:Neo";
  const setActiveTab = useSetAtom(activeTabAtom);
  const setTabs = useSetAtom(tabsAtom);
  const setEditing = useSetAtom(currentBoardEditingAtom);
  const setPanel = useSetAtom(currentTabSelectedAtom);
  const setAnalysis = useSetAtom(currentAnalysisTabAtom);
  const requestAnalysis = useSetAtom(requestPositionAnalysisAtom);
  const root = useStore(store, (s) => s.root);
  const headers = useStore(store, (s) => s.headers);
  const original = useStore(store, (s) => s.currentNode().fen);
  const dirty = useStore(store, (s) => s.dirty);
  const protect =
    tab.gameOrigin.kind !== "none" ||
    root.children.length > 0 ||
    !!root.comment ||
    !!root.annotations.length ||
    !!root.shapes.length ||
    !!headers.white ||
    !!headers.black;
  const [saved, setSaved] = useAtom(currentPositionDraftAtom);
  const draft = saved ?? startDraft(original, !protect && !dirty);
  const { fen } = draft;
  const setup = parseFen(fen).unwrap();
  const [, error] = positionFromFen(fen);
  const [tool, setTool] = useState<Tool>("move");
  const [orientation, setOrientation] = useState<Color>(headers.orientation ?? "white");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [importingImage, setImportingImage] = useState(false);
  const [importedImage, setImportedImage] = useState(false);
  const board = useRef<HTMLDivElement>(null);
  const dragging = useRef<ChessPiece | null>(null);
  const commit = (next: string) => setSaved((current) => updateDraft(current ?? draft, next));
  const step = (undo: boolean) => setSaved((current) => stepDraft(current ?? draft, undo));
  const close = () => {
    setSaved(null);
    setEditing(false);
  };
  const copy = protect && fen !== original;
  const apply = async () => {
    if (error || busy) return;
    const tree = defaultTree(fen);
    tree.headers.orientation = orientation;
    if (copy) {
      setBusy(true);
      try {
        await createTab({
          tab: { type: "analysis", name: t("Home.Card.AnalysisBoard.Title") },
          setTabs,
          setActiveTab: (id) => {
            close();
            setActiveTab(id);
            setPanel("analysis");
            setAnalysis("engines");
            requestAnalysis();
          },
          pgn: "*",
          headers: tree.headers,
        });
      } catch (e) {
        setFailure(String(e));
        setBusy(false);
      }
      return;
    }
    if (fen !== original || (!protect && !dirty)) {
      store.getState().setState({ ...tree, dirty: true });
    } else if (!protect && orientation !== headers.orientation) {
      store.getState().setHeaders({ ...headers, orientation });
    }
    close();
    setPanel("analysis");
    setAnalysis("engines");
    requestAnalysis();
  };
  useHotkeys([
    ["Escape", () => setTool("move")],
    ["mod+Z", () => step(true)],
    ["mod+shift+Z", () => step(false)],
  ]);
  const paint = (event: MouseEvent, piece: ChessPiece | null) => {
    const rect = board.current?.querySelector("cg-board")?.getBoundingClientRect();
    if (!rect) return;
    const square = editorSquare(
      (event.clientX - rect.left) / rect.width,
      (event.clientY - rect.top) / rect.height,
      orientation,
    );
    if (square !== undefined) commit(putPiece(fen, square, piece));
  };
  const tools = (
    <Stack gap="md">
      <Group justify="space-between">
        <Text fw={700} size="lg">
          {t("Board.Action.EditPosition")}
        </Text>
        <Group gap={5}>
          {[true, false].map((undo) => {
            const label = undo ? t("Editor.Undo") : t("Editor.Redo");
            return (
              <Tooltip key={label} label={label}>
                <ActionIcon
                  aria-label={label}
                  variant="default"
                  disabled={!(undo ? draft.past : draft.future).length}
                  onClick={() => step(undo)}
                >
                  {undo ? <IconArrowBackUp size={18} /> : <IconArrowForwardUp size={18} />}
                </ActionIcon>
              </Tooltip>
            );
          })}
        </Group>
      </Group>
      <Group grow>
        <Button
          variant={tool === "move" ? "filled" : "default"}
          aria-pressed={tool === "move"}
          leftSection={<IconPointer size={18} />}
          onClick={() => setTool("move")}
        >
          {t("Editor.Move")}
        </Button>
        <Button
          variant={tool === "erase" ? "filled" : "default"}
          aria-pressed={tool === "erase"}
          color="red"
          leftSection={<IconEraser size={18} />}
          onClick={() => setTool("erase")}
        >
          {t("Editor.Erase")}
        </Button>
      </Group>
      <div className={css.palette} data-center-neo={centerNeo || undefined}>
        {COLORS.map((color) =>
          ROLES.map((role) => {
            const piece = { role, color };
            const selected = typeof tool === "object" && tool.color === color && tool.role === role;
            const label =
              (color === "white" ? t("Fen.White") : t("Fen.Black")) +
              " · " +
              {
                king: t("Coach.King"),
                queen: t("Coach.Queen"),
                rook: t("Coach.Rook"),
                bishop: t("Coach.Bishop"),
                knight: t("Coach.Knight"),
                pawn: t("Coach.Pawn"),
              }[role];
            return (
              <button
                type="button"
                key={color + role}
                title={label}
                aria-label={label}
                aria-pressed={selected}
                draggable
                onDragStart={(e) => {
                  dragging.current = piece;
                  e.dataTransfer.setData("text/plain", role);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onDragEnd={() => {
                  dragging.current = null;
                }}
                onClick={() => setTool(selected ? "move" : piece)}
              >
                <span aria-hidden="true">
                  <Piece piece={piece} />
                </span>
              </button>
            );
          }),
        )}
      </div>
      <Text size="sm" c="dimmed">
        {tool === "move"
          ? t("Editor.MoveHint")
          : tool === "erase"
            ? t("Editor.EraseHint")
            : t("Editor.PaintHint")}
      </Text>
      <Group grow>
        <Button
          variant="default"
          leftSection={<IconTrash size={16} />}
          onClick={() => commit(EMPTY_FEN)}
        >
          {t("Editor.Clear")}
        </Button>
        <Button
          variant="default"
          leftSection={<IconChess size={16} />}
          onClick={() => commit(INITIAL_FEN)}
        >
          {t("Editor.Initial")}
        </Button>
      </Group>
      <Group grow>
        <Button
          variant="default"
          leftSection={<IconPhotoPlus size={18} />}
          onClick={() => setImportingImage(true)}
        >
          {t("Import.Image.Select")}
        </Button>
        {importedImage && (
          <Button variant="default" onClick={() => commit(rotateImagePosition(fen))}>
            {t("Editor.Image.Rotate")}
          </Button>
        )}
      </Group>
    </Stack>
  );
  const options = (
    <Stack gap="md">
      <SegmentedControl
        fullWidth
        value={setup.turn}
        onChange={(turn) => commit(changeTurn(fen, turn as Color))}
        data={[
          { value: "white", label: t("Fen.WhiteToMove") },
          { value: "black", label: t("Fen.BlackToMove") },
        ]}
      />
      <details className={css.details}>
        <summary>{t("Editor.Advanced")}</summary>
        <Stack gap="sm" mt="sm">
          <Text fw={600} size="sm">
            {t("Editor.Castling")}
          </Text>
          {COLORS.map((color) => (
            <Group key={color} justify="space-between">
              <Text size="sm">{color === "white" ? t("Fen.White") : t("Fen.Black")}</Text>
              <Group>
                {(["h", "a"] as const).map((side) => {
                  const rook = castleRook(setup, color, side);
                  return (
                    <Checkbox
                      key={side}
                      label={side === "h" ? "O-O" : "O-O-O"}
                      disabled={rook === undefined}
                      checked={rook !== undefined && setup.castlingRights.has(rook)}
                      onChange={(e) => {
                        if (rook !== undefined)
                          commit(
                            makeFen({
                              ...setup,
                              castlingRights: setup.castlingRights.set(
                                rook,
                                e.currentTarget.checked,
                              ),
                            }),
                          );
                      }}
                    />
                  );
                })}
              </Group>
            </Group>
          ))}
          <Text size="sm" fw={600}>
            FEN
          </Text>
          <FenSearch currentFen={fen} onPosition={commit} />
        </Stack>
      </details>
      <Text size="sm" c={error ? "yellow" : "dimmed"} role="status">
        {error
          ? ["Errors.EmptyBoard", "Errors.InvalidKings"].includes(chessopsError(error))
            ? t("Editor.Kings")
            : chessopsError(error) === "Errors.OppositeCheck"
              ? t("Editor.Check")
              : t(chessopsError(error))
          : copy
            ? t("Editor.CopyHint")
            : t("Editor.Ready")}
      </Text>
      {failure && <Text c="red">{failure}</Text>}
      <Group wrap="wrap">
        <Button variant="default" onClick={close} disabled={busy}>
          {t("Common.Cancel")}
        </Button>
        <Button
          flex={1}
          loading={busy}
          disabled={!!error}
          onClick={apply}
          leftSection={<IconZoomCheck size={19} />}
        >
          {copy ? t("Editor.Copy") : t("Editor.Analyze")}
        </Button>
      </Group>
    </Stack>
  );
  return (
    <>
      <Portal target="#left" style={{ height: "100%" }}>
        <div className={css.left}>
          <div className={css.boardArea}>
            <div
              ref={board}
              className={css.board}
              data-center-neo={centerNeo || undefined}
              data-tool={typeof tool === "object" ? "paint" : tool}
              onClick={(e) => {
                if (tool !== "move") paint(e, tool === "erase" ? null : tool);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                paint(e, null);
              }}
              onDragOver={(e) => {
                if (dragging.current) e.preventDefault();
              }}
              onDrop={(e) => {
                if (dragging.current) {
                  e.preventDefault();
                  paint(e, dragging.current);
                  dragging.current = null;
                }
              }}
            >
              <Chessground
                key={tool === "move" ? "move" : "paint"}
                fen={fen}
                orientation={orientation}
                turnColor={setup.turn}
                viewOnly={tool !== "move"}
                autoCastle={false}
                highlight={{ lastMove: false, check: false }}
                animation={{ enabled: false }}
                drawable={{ enabled: false, visible: false }}
                premovable={{ enabled: false }}
                movable={{ free: true, color: "both", showDests: false }}
                draggable={{ enabled: true, deleteOnDropOff: true }}
                setBoardFen={(placement) => commit(editBoard(fen, placement))}
              />
            </div>
          </div>
          <Group justify="space-between">
            <Text size="sm" c="dimmed">
              {t("Editor.Shortcuts")}
            </Text>
            <Button
              variant="subtle"
              size="compact-sm"
              leftSection={<IconArrowsExchange size={16} />}
              onClick={() => setOrientation(orientation === "white" ? "black" : "white")}
            >
              {t("Editor.Flip")}
            </Button>
          </Group>
        </div>
      </Portal>
      <Portal target="#topRight" style={{ height: "100%" }}>
        <Paper withBorder className={css.panel}>
          {tools}
          {compact && options}
        </Paper>
      </Portal>
      {!compact && (
        <Portal target="#bottomRight" style={{ height: "100%" }}>
          <Paper withBorder className={css.panel}>
            {options}
          </Paper>
        </Portal>
      )}
      {importingImage && (
        <PositionImageImport
          initialOrientation={orientation}
          onClose={() => setImportingImage(false)}
          onImport={(placement, bottom, detail) => {
            commit(imagePosition(placement, bottom, setup.turn, detail));
            setOrientation(bottom);
            setTool("move");
            setImportedImage(true);
            setImportingImage(false);
          }}
        />
      )}
    </>
  );
}
