import { Paper } from "@mantine/core";
import type { ReactNode, UIEventHandler } from "react";
import classes from "./BoardPanel.module.css";

/** The single card at the right of a board. */
export function BoardPanel({ children }: { children: ReactNode }) {
  return (
    <Paper withBorder className={classes.panel}>
      {children}
    </Paper>
  );
}

/**
 * The part of the card above the moves. By default it is as tall as its content;
 * `fill` gives it a fixed share of the height and `only` all of it (no moves below).
 */
export function PanelContent({
  children,
  fill,
  only,
}: {
  children: ReactNode;
  fill?: boolean;
  only?: boolean;
}) {
  return (
    <div className={classes.content} data-fill={fill || undefined} data-only={only || undefined}>
      {children}
    </div>
  );
}

export function PanelScroll({
  children,
  onScroll,
}: {
  children: ReactNode;
  onScroll?: UIEventHandler;
}) {
  return (
    <div className={classes.scroll} onScroll={onScroll}>
      {children}
    </div>
  );
}

/** Move list and navigation, always at the bottom of the card. */
export function PanelMoves({ children }: { children: ReactNode }) {
  return <div className={classes.moves}>{children}</div>;
}
