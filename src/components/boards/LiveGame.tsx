import { Badge, Group, Paper, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { StoreApi } from "zustand";
import type { TreeStoreState } from "@/state/store/tree";
import {
  CHESSCOM_POLL_MS,
  getChessComGame,
  type LiveSnapshot,
  sleep,
  watchLichessGame,
} from "@/utils/live";
import type { LiveSource } from "@/utils/tabs";

export type LiveStatus = "connecting" | "live" | "ended" | "error";

function applySnapshot(store: StoreApi<TreeStoreState>, snapshot: LiveSnapshot) {
  const state = store.getState();
  state.syncLiveMoves(snapshot.moves, snapshot.clocks);
  const headers = store.getState().headers;
  const next = {
    ...headers,
    white: snapshot.white?.name ?? headers.white,
    white_elo: snapshot.white?.rating ?? headers.white_elo,
    black: snapshot.black?.name ?? headers.black,
    black_elo: snapshot.black?.rating ?? headers.black_elo,
    result: snapshot.result ?? headers.result,
  };
  if (
    next.white !== headers.white ||
    next.black !== headers.black ||
    next.white_elo !== headers.white_elo ||
    next.black_elo !== headers.black_elo ||
    next.result !== headers.result
  ) {
    state.setHeaders(next);
  }
}

/** Keeps the tab's game in step with the game being watched, while the tab is open. */
export function useLiveGame(store: StoreApi<TreeStoreState>, live: LiveSource | undefined) {
  // The source object is recreated on every tab change: depend on its fields.
  const kind = live?.kind;
  const gameId = live?.kind === "lichess" ? live.gameId : undefined;
  const url = live?.kind === "chesscom" ? live.url : undefined;
  const player = live?.kind === "chesscom" ? live.player : undefined;
  const key = `${kind}:${gameId ?? url}`;
  const [state, setState] = useState<{ key: string; status: LiveStatus } | null>(null);

  useEffect(() => {
    if (!kind) return;
    const controller = new AbortController();
    const { signal } = controller;
    const setStatus = (status: LiveStatus) => {
      if (!signal.aborted) setState({ key, status });
    };
    const onUpdate = (snapshot: LiveSnapshot) => {
      if (signal.aborted) return;
      applySnapshot(store, snapshot);
      setStatus(snapshot.result ? "ended" : "live");
    };

    if (gameId) {
      watchLichessGame(gameId, signal, onUpdate).catch(() => setStatus("error"));
    } else if (url && player) {
      (async () => {
        let misses = 0;
        while (!signal.aborted) {
          try {
            const snapshot = await getChessComGame(player, url);
            if (signal.aborted) return;
            if (snapshot) {
              misses = 0;
              onUpdate(snapshot);
              if (snapshot.result) return;
            } else if (++misses >= 3) {
              // Gone from the ongoing games and not (yet) in the archive.
              setStatus("error");
              return;
            }
          } catch {
            setStatus("error");
          }
          await sleep(CHESSCOM_POLL_MS, signal);
        }
      })();
    }

    return () => controller.abort();
  }, [key, kind, gameId, url, player, store]);

  return state?.key === key ? state.status : "connecting";
}

const COLORS: Record<LiveStatus, string> = {
  connecting: "gray",
  live: "red",
  ended: "gray",
  error: "orange",
};

export function LiveGameBar({ live, status }: { live: LiveSource; status: LiveStatus }) {
  const { t } = useTranslation();
  return (
    <Paper withBorder px="sm" py={6}>
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Group gap="xs" wrap="nowrap">
          <Badge color={COLORS[status]} variant={status === "live" ? "filled" : "light"}>
            {t(`Live.Status.${status}`)}
          </Badge>
          <Text size="xs" c="dimmed" truncate>
            {live.kind === "lichess" ? "Lichess" : t("Live.ChessComDaily")}
          </Text>
        </Group>
        {status === "live" && (
          <Text size="xs" c="dimmed" ta="right">
            {t("Live.FollowHint")}
          </Text>
        )}
      </Group>
    </Paper>
  );
}
