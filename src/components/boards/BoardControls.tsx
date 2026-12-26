import { Button, Menu, Tooltip } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconArrowBackUp,
  IconCamera,
  IconDeviceFloppy,
  IconEdit,
  IconEditOff,
  IconEraser,
  IconPlayerPlay,
  IconStar,
  IconStarFilled,
  IconSwitchVertical,
  IconZoomCheck,
} from "@tabler/icons-react";
import { useLoaderData } from "@tanstack/react-router";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { error } from "@tauri-apps/plugin-log";
import domtoimage from "dom-to-image-more";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { memo, type ReactNode, useContext, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import {
  activeTabAtom,
  autoSaveAtom,
  currentTabAtom,
  eraseDrawablesOnClickAtom,
  tabsAtom,
} from "@/state/atoms";
import { keyMapAtom } from "@/state/keybinds";
import { FAVORITE_YELLOW, useFavorites } from "@/utils/accounts/favorites";
import { getPGN } from "@/utils/chess";
import { createTab } from "@/utils/tabs";
import classes from "./BoardControls.module.css";

/** A labelled button in the row under the board. */
export function ControlButton({
  icon,
  label,
  hint,
  onClick,
  loading,
  dirty,
  disabled,
  active,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  onClick: () => void;
  loading?: boolean;
  dirty?: boolean;
  disabled?: boolean;
  /** For a button that switches something on and off. */
  active?: boolean;
}) {
  return (
    <Tooltip label={hint ?? label} openDelay={500}>
      <Button
        variant="subtle"
        color="gray"
        size="compact-md"
        px="sm"
        h="2rem"
        className={classes.button}
        leftSection={icon}
        aria-label={label}
        aria-busy={loading}
        loading={loading}
        disabled={disabled}
        data-dirty={dirty || undefined}
        data-active={active || undefined}
        aria-pressed={active}
        onClick={onClick}
      >
        {label}
      </Button>
    </Tooltip>
  );
}

/** Star toggle for a game opened from a database (account or not). */
function FavoriteButton({ database }: { database: string }) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const headers = useStore(store, (s) => s.headers);
  const { isFavorite, toggle } = useFavorites(database);
  const fav = isFavorite(headers);
  return (
    <ControlButton
      icon={fav ? <IconStarFilled size={17} color={FAVORITE_YELLOW} /> : <IconStar size={17} />}
      label={t("Board.Controls.Favorite")}
      hint={t(fav ? "Databases.Favorites.Remove" : "Databases.Favorites.Add")}
      onClick={() => void toggle(headers)}
    />
  );
}

/** Menu entry that saves the board as a PNG image. */
export function SnapshotMenuItem() {
  const { t } = useTranslation();
  const { documentDir } = useLoaderData({ from: "/" });
  const takeSnapshot = async () => {
    const snapshotTarget = document.querySelector(".cg-wrap") as HTMLElement | null;
    const board = snapshotTarget?.querySelector("cg-board");
    if (!snapshotTarget || !board) return;

    const { width, height } = board.getBoundingClientRect();
    domtoimage
      .toBlob(snapshotTarget, {
        width,
        height,
        style: { padding: "0", margin: "0", overflow: "hidden" },
      })
      .then(async (blob) => {
        if (blob == null) return;

        const filePath = await save({
          title: t("Board.Controls.SaveImage"),
          defaultPath: documentDir,
          filters: [
            {
              name: t("Common.PNGImage"),
              extensions: ["png"],
            },
          ],
        });
        const arrayBuffer = await blob.arrayBuffer();
        if (filePath == null) return;
        await writeFile(filePath, new Uint8Array(arrayBuffer));
      });
  };

  return (
    <Menu.Item leftSection={<IconCamera size={16} />} onClick={() => void takeSnapshot()}>
      {t("Board.Controls.SaveImage")}
    </Menu.Item>
  );
}

interface BoardControlsProps {
  editingMode: boolean;
  toggleEditingMode: () => void;
  dirty: boolean;
  saveFile?: () => void;
  canTakeBack?: boolean;
  onTakeBack?: () => void;
  disableVariations?: boolean;
  allowEditing?: boolean;
  /** Hides "Play from here" / "Analyze". */
  hideModeSwitch?: boolean;
}

function BoardControls({
  editingMode,
  toggleEditingMode,
  dirty,
  saveFile,
  canTakeBack,
  onTakeBack,
  disableVariations,
  allowEditing,
  hideModeSwitch,
}: BoardControlsProps) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const headers = useStore(store, (s) => s.headers);
  const root = useStore(store, (s) => s.root);
  const selectedPosition = useStore(store, (s) => s.position);
  const setHeaders = useStore(store, (s) => s.setHeaders);
  const clearShapes = useStore(store, (s) => s.clearShapes);

  const keyMap = useAtomValue(keyMapAtom);
  const [currentTab, setCurrentTab] = useAtom(currentTabAtom);
  const setTabs = useSetAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);
  const autoSave = useAtomValue(autoSaveAtom);
  const eraseDrawablesOnClick = useAtomValue(eraseDrawablesOnClickAtom);
  const creatingPlayTab = useRef(false);
  const [isCreatingPlayTab, setIsCreatingPlayTab] = useState(false);
  const modeActionLabel = t(
    currentTab?.type === "analysis" ? "Board.Action.PlayFromHere" : "Board.Action.AnalyzeGame",
  );

  const orientation = headers.orientation || "white";
  const toggleOrientation = () =>
    setHeaders({
      ...headers,
      fen: root.fen,
      orientation: orientation === "black" ? "white" : "black",
    });

  async function changeTabType() {
    if (creatingPlayTab.current) return;
    if (currentTab?.type !== "analysis") {
      setCurrentTab((tab) => ({ ...tab, type: "analysis" }));
      return;
    }

    // Block same-tick clicks before the loading state renders the button disabled.
    creatingPlayTab.current = true;
    setIsCreatingPlayTab(true);
    try {
      const playHeaders = { ...headers, fen: root.fen, result: "*" as const, start: [] };
      // An empty path skips even the FEN headers, so serialize a childless root instead.
      const pgn = getPGN(selectedPosition.length ? root : { ...root, children: [] }, {
        headers: playHeaders,
        path: selectedPosition.length ? selectedPosition : null,
        variations: false,
        comments: false,
        glyphs: false,
        extraMarkups: false,
      });
      await createTab({
        tab: { name: currentTab.name, type: "play" },
        setTabs,
        setActiveTab,
        pgn,
        headers: playHeaders,
        position: selectedPosition.map(() => 0),
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      void error(message).catch(console.error);
      notifications.show({ title: t("Common.Error"), message, color: "red" });
    } finally {
      creatingPlayTab.current = false;
      setIsCreatingPlayTab(false);
    }
  }

  return (
    <div className={classes.row}>
      <ControlButton
        icon={<IconSwitchVertical size={17} />}
        label={t("Board.Controls.Flip")}
        hint={t("Board.Action.FlipBoard", { key: keyMap.SWAP_ORIENTATION.keys })}
        onClick={toggleOrientation}
      />
      {canTakeBack && onTakeBack && (
        <ControlButton
          icon={<IconArrowBackUp size={17} />}
          label={t("Train.TakeBack")}
          onClick={onTakeBack}
        />
      )}
      {!hideModeSwitch && (
        <ControlButton
          icon={
            currentTab?.type === "analysis" ? (
              <IconPlayerPlay size={17} />
            ) : (
              <IconZoomCheck size={17} />
            )
          }
          label={modeActionLabel}
          loading={isCreatingPlayTab}
          onClick={changeTabType}
        />
      )}
      {(!disableVariations || allowEditing) && (
        <ControlButton
          icon={editingMode ? <IconEditOff size={17} /> : <IconEdit size={17} />}
          label={t(allowEditing ? "Board.Controls.SetUp" : "Common.Edit")}
          hint={t("Board.Action.EditPosition")}
          onClick={() => toggleEditingMode()}
        />
      )}
      {!eraseDrawablesOnClick && !allowEditing && (
        <ControlButton
          icon={<IconEraser size={17} />}
          label={t("Board.Controls.ClearArrows")}
          hint={t("Board.Action.ClearDrawings")}
          onClick={() => clearShapes()}
        />
      )}
      {currentTab?.gameOrigin.kind === "database" && (
        <FavoriteButton database={currentTab.gameOrigin.database} />
      )}
      {saveFile && (
        <ControlButton
          icon={<IconDeviceFloppy size={17} />}
          label={t("Common.Save")}
          hint={t("Board.Action.SavePGN", { key: keyMap.SAVE_FILE.keys })}
          dirty={dirty && !autoSave}
          onClick={() => saveFile()}
        />
      )}
    </div>
  );
}

export default memo(BoardControls);
