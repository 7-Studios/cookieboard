import { Box, Loader, rgba, useMantineTheme } from "@mantine/core";
import { IconFlag } from "@tabler/icons-react";
import { useAtom } from "jotai";
import type { ReactNode, RefObject } from "react";
import { currentShowCommentsAtom, moveNotationTypeAtom } from "@/state/atoms";
import { type Annotation, addPieceSymbol } from "@/utils/annotation";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { CLASSIFICATION_COLORS } from "@/components/icons/classification/glyphs";
import type { Classification } from "@/utils/classification/types";

/** Categories that show their icon (and color the move) in the move list. */
const MOVE_LIST_ICONS = new Set<Classification>([
  "brilliant",
  "great",
  "best",
  "mistake",
  "miss",
  "blunder",
]);
import classes from "./MoveCell.module.css";

interface MoveCellProps {
  annotations: Annotation[];
  isStart: boolean;
  isCurrentVariation: boolean;
  move: string;
  onClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  fullWidth?: boolean;
  rightAccessory?: ReactNode;
  ref?: RefObject<HTMLButtonElement>;
  /** CookieBoard move classification from the active report. */
  classification?: Classification | null;
  /** The move is being classified live: a spinner sits where the icon goes. */
  analysing?: boolean;
  analysingLabel?: string;
}

function MoveCell(props: MoveCellProps) {
  const [moveNotationType] = useAtom(moveNotationTypeAtom);
  const [showComments] = useAtom(currentShowCommentsAtom);
  // Text color comes only from the classification (see MOVE_LIST_ICONS below); NAGs
  // such as "?!" (written by the report) used to tint the move and the selected-move
  // background amber, which read like a classification color.
  const color = "gray";
  const theme = useMantineTheme();
  const hoverOpacity = props.isCurrentVariation ? 0.25 : 0.1;
  let baseLight = theme.colors.gray[8];
  let hoverLight = rgba(baseLight, hoverOpacity);
  let baseDark = theme.colors.gray[1];
  let hoverDark = rgba(baseDark, hoverOpacity);
  let darkBg = "transparent";
  let lightBg = "transparent";

  if (props.isCurrentVariation) {
    darkBg = rgba(theme.colors[color][6], 0.2);
    lightBg = rgba(theme.colors[color][6], 0.2);
    hoverLight = rgba(lightBg, 0.25);
    hoverDark = rgba(darkBg, 0.25);
  }

  // Like chess.com's move list: only these categories get an icon and a colored move.
  const shownClassification =
    props.classification && MOVE_LIST_ICONS.has(props.classification) ? props.classification : null;

  return (
    <Box
      ref={props.ref}
      component="button"
      className={`${classes.cell} ${props.fullWidth ? classes.cellFullWidth : ""}`}
      style={{
        "--light-color": baseLight,
        "--light-hover-color": hoverLight,
        "--dark-color": baseDark,
        "--dark-hover-color": hoverDark,
        "--dark-bg": darkBg,
        "--light-bg": lightBg,
      }}
      onClick={props.onClick}
      onContextMenu={props.onContextMenu}
    >
      <Box
        component="span"
        className={classes.moveText}
        style={
          shownClassification ? { color: CLASSIFICATION_COLORS[shownClassification] } : undefined
        }
      >
        {props.isStart && <IconFlag style={{ marginRight: 5 }} size="0.875rem" />}
        {props.analysing && !props.classification && (
          <span className={classes.classification} title={props.analysingLabel} data-live-analysing>
            <Loader size={15} color="gray" />
          </span>
        )}
        {shownClassification && (
          <span className={classes.classification}>
            <ClassificationIcon classification={shownClassification} size={15} />
          </span>
        )}
        {moveNotationType === "symbols" ? addPieceSymbol(props.move) : props.move}
        {/* With a Game Review classification the icon replaces the NAG symbols. */}
        {showComments && !props.classification ? props.annotations.join("") : ""}
      </Box>
      {props.rightAccessory && (
        <Box component="span" className={classes.rightAccessory}>
          {props.rightAccessory}
        </Box>
      )}
    </Box>
  );
}

export default MoveCell;
