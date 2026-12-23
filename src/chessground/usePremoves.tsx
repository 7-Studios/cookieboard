import type { Api } from "@lichess-org/chessground/api";
import type { Config } from "@lichess-org/chessground/config";
import type { Key, SetPremoveMetadata } from "@lichess-org/chessground/types";
import { parseSquare, type NormalMove } from "chessops";
import { useAtomValue } from "jotai";
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import PromotionModal from "@/components/boards/PromotionModal";
import { autoPromoteAtom } from "@/state/atoms";
import { playSoundEvent } from "@/utils/sound";
import { projectPremoves, type Premove } from "./premoves";

function toMove(move: Premove): NormalMove {
  return { from: parseSquare(move.from)!, to: parseSquare(move.to)!, promotion: move.promotion };
}

export function usePremoves(
  apiRef: RefObject<Api | null>,
  props: Config,
  play?: (move: NormalMove, premove: boolean) => void,
) {
  const [queue, setQueue] = useState<Premove[]>([]);
  const [pending, setPending] = useState<Premove | null>(null);
  const autoPromote = useAtomValue(autoPromoteAtom);
  const color = props.movable?.color;
  const active = props.premovable?.enabled && play && !props.viewOnly && color && color !== "both";
  const consumed = useRef<string | undefined>(undefined);

  const cancel = useCallback(() => {
    apiRef.current?.cancelPremove();
    setQueue([]);
    setPending(null);
  }, [apiRef]);

  function enqueue(move: Premove) {
    setQueue((previous) => [...previous, move]);
    playSoundEvent("premove", { exact: true, force: true });
  }

  /** Moves chessground's own premove, if it is still the given one, into the queue. */
  function accept(from: Key, to: Key, metadata?: SetPremoveMetadata) {
    const api = apiRef.current;
    const current = api?.state.premovable.current;
    if (!api || current?.[0] !== from || current[1] !== to) return;
    api.cancelPremove();
    const piece = api.state.pieces.get(from);
    if (!piece || piece.color !== color) return;
    if (piece.role === "pawn" && to[1] === (color === "white" ? "8" : "1")) {
      if (!autoPromote || metadata?.ctrlKey) setPending({ from, to });
      else enqueue({ from, to, promotion: "queen" });
    } else enqueue({ from, to });
    props.premovable?.events?.set?.(from, to, metadata);
  }

  // Chessground reports a premove from a timer, after it may already have painted the
  // piece back on its old square, and a quick second grab would cancel it. Queue it
  // while the input event is still being handled instead. Chessground listens on the
  // board and the document, so its handlers have always run when the event gets here.
  useLayoutEffect(() => {
    if (!active) return;
    const settle = () => {
      const api = apiRef.current;
      const current = api?.state.premovable.current;
      if (!api || !current) return;
      const { ctrlKey } = api.state.stats;
      flushSync(() => accept(current[0], current[1], { ctrlKey }));
    };
    const events = ["mousedown", "mouseup", "touchstart", "touchend"];
    for (const event of events) window.addEventListener(event, settle);
    return () => {
      for (const event of events) window.removeEventListener(event, settle);
    };
  });

  // Consume at most one entry per real position, even if React replays effects.
  useLayoutEffect(() => {
    if (!active) {
      if (queue.length || pending) cancel();
      consumed.current = undefined;
      return;
    }
    if (props.turnColor !== color) {
      consumed.current = undefined;
      return;
    }
    const next = queue[0];
    if (!next || !props.fen || consumed.current === props.fen) return;
    if (!props.movable?.dests?.get(next.from)?.includes(next.to)) {
      cancel();
      return;
    }
    consumed.current = props.fen;
    setQueue(queue.slice(1));
    play(toMove(next), true);
  }, [
    active,
    cancel,
    color,
    pending,
    play,
    props.fen,
    props.movable?.dests,
    props.turnColor,
    queue,
  ]);

  const premovable: Config["premovable"] = active
    ? {
        ...props.premovable,
        enabled: !pending,
        showDests: props.movable?.showDests ?? true,
        events: {
          ...props.premovable?.events,
          set: accept,
        },
      }
    : (props.premovable ?? {});

  const preview =
    active && props.fen && queue.length
      ? projectPremoves(props.fen, color, queue, props.highlight?.custom)
      : undefined;

  const modal =
    active && pending ? (
      <PromotionModal
        pendingMove={toMove(pending)}
        turn={color}
        orientation={props.orientation ?? "white"}
        cancelMove={() => setPending(null)}
        confirmMove={(promotion) => {
          setPending(null);
          const move = { ...pending, promotion };
          // A choice made after the reply is a regular timed move.
          if (props.turnColor !== color || queue.length) enqueue(move);
          else if (props.movable?.dests?.get(move.from)?.includes(move.to))
            play(toMove(move), false);
        }}
      />
    ) : null;
  return { cancel, modal, premovable, preview, hasQueue: !!queue.length || !!pending };
}
