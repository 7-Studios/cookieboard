import {
  ActionIcon,
  Button,
  Card,
  Center,
  Group,
  Loader,
  SegmentedControl,
  Select,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconStar, IconStarFilled } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useAtom, useSetAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import type { NormalizedGame } from "@/bindings";
import {
  GameFooter,
  MiniBoard,
  PlayerLine,
  ResultCell,
  TimeControl,
  useGameMeta,
} from "@/components/databases/gameCard/GameParts";
import { activeTabAtom, tabsAtom } from "@/state/atoms";
import { FAVORITE_YELLOW, useFavorites } from "@/utils/accounts/favorites";
import { gameKey } from "@/utils/accounts/retention";
import { getDatabases, query_games, type SuccessDatabaseInfo } from "@/utils/db";
import { accountOwner } from "@/utils/gameDisplay";
import { createTab } from "@/utils/tabs";
import classes from "./DatabaseViewer.module.css";

const viewerDatabaseAtom = atomWithStorage<string | null>("home-db-viewer-database", null);
const viewerSortAtom = atomWithStorage<"recent" | "favorites">("home-db-viewer-sort", "recent");

const PAGE = 20;
/** Databases up to this size are loaded whole, so "favorites first" can sort them. */
const LOAD_ALL_MAX = 5000;

function GameHistoryCard({
  game,
  owner,
  favorite,
  onToggleFavorite,
  onOpen,
}: {
  game: NormalizedGame;
  owner: string | null;
  favorite: boolean;
  onToggleFavorite: () => void;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const { final, opening } = useGameMeta(game);
  return (
    <UnstyledButton className={classes.card} onClick={onOpen}>
      <MiniBoard fen={final?.fen ?? game.fen} />
      <div className={classes.body}>
        <div className={classes.main}>
          <TimeControl tc={game.time_control} />
          <div className={classes.players}>
            <PlayerLine name={game.white} rating={game.white_elo} color="white" />
            <PlayerLine name={game.black} rating={game.black_elo} color="black" />
          </div>
          <ResultCell game={game} owner={owner} />
          <ActionIcon
            variant="subtle"
            color={favorite ? "yellow" : "gray"}
            aria-label={t(favorite ? "Databases.Favorites.Remove" : "Databases.Favorites.Add")}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite();
            }}
          >
            {favorite ? (
              <IconStarFilled size="1rem" color={FAVORITE_YELLOW} />
            ) : (
              <IconStar size="1rem" />
            )}
          </ActionIcon>
        </div>
        <Group justify="space-between" wrap="nowrap" gap="xs">
          <GameFooter opening={opening} plies={game.ply_count} ending={final?.ending} />
          <Text size="xs" c="dimmed" className={classes.date}>
            {game.date}
          </Text>
        </Group>
      </div>
    </UnstyledButton>
  );
}

/** Home: games of one database as chess.com "Game History" cards. */
export function DatabaseViewer() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const setTabs = useSetAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);
  const [stored, setStored] = useAtom(viewerDatabaseAtom);
  const [sort, setSort] = useAtom(viewerSortAtom);
  const [visible, setVisible] = useState(PAGE);

  const { data: databases } = useSWR("databases", getDatabases);
  const usable = (databases ?? []).filter((d): d is SuccessDatabaseInfo => d.type === "success");
  const file =
    usable.find((d) => d.file === stored)?.file ??
    usable.find((d) => accountOwner(d.file))?.file ??
    usable[0]?.file ??
    null;
  const database = usable.find((d) => d.file === file);
  const owner = file ? accountOwner(file) : null;
  const loadAll = (database?.game_count ?? 0) <= LOAD_ALL_MAX;

  const { favorites, isFavorite, toggle } = useFavorites(file);
  const { data, isLoading } = useSWR(
    file ? ["home-db-viewer", file, loadAll ? "all" : visible] : null,
    async () =>
      (
        await query_games(file!, {
          options: {
            skipCount: true,
            page: 1,
            pageSize: loadAll ? LOAD_ALL_MAX : visible,
            sort: "date",
            direction: "desc",
          },
        })
      ).data,
  );

  const games = useMemo(() => {
    const all = data ?? [];
    if (sort !== "favorites" || !loadAll) return all;
    // Stable: favorites first, each group still newest first.
    return [
      ...all.filter((g) => favorites.has(gameKey(g))),
      ...all.filter((g) => !favorites.has(gameKey(g))),
    ];
  }, [data, sort, loadAll, favorites]);
  const shown = games.slice(0, visible);
  const hasMore = loadAll ? games.length > visible : (data?.length ?? 0) >= visible;

  const open = (game: NormalizedGame) => {
    void createTab({
      tab: { name: `${game.white} - ${game.black}`, type: "analysis" },
      setTabs,
      setActiveTab,
      pgn: game.moves,
      headers: game,
      gameOrigin: { kind: "database", database: file!, gameId: game.id },
    });
    void navigate({ to: "/" });
  };

  return (
    <Card shadow="sm" p="md" radius="md" withBorder>
      <Group justify="space-between" mb="sm" wrap="wrap" gap="sm">
        <Text fw={600} size="lg">
          {t("Home.DatabaseViewer.Title")}
        </Text>
        <Group gap="sm" wrap="wrap">
          <Select
            size="xs"
            w={220}
            allowDeselect={false}
            placeholder={t("Home.DatabaseViewer.PickDatabase")}
            data={usable.map((d) => ({ value: d.file, label: d.title || d.filename }))}
            value={file}
            onChange={(v) => {
              setStored(v);
              setVisible(PAGE);
            }}
          />
          <SegmentedControl
            size="xs"
            value={loadAll ? sort : "recent"}
            onChange={(v) => {
              setSort(v as "recent" | "favorites");
              setVisible(PAGE);
            }}
            data={[
              { value: "recent", label: t("Home.DatabaseViewer.Recent") },
              {
                value: "favorites",
                label: t("Home.DatabaseViewer.FavoritesFirst"),
                disabled: !loadAll,
              },
            ]}
          />
        </Group>
      </Group>
      {!file ? (
        <Center h={120}>
          <Text c="dimmed">{t("Home.DatabaseViewer.NoDatabases")}</Text>
        </Center>
      ) : isLoading && !data ? (
        <Center h={120}>
          <Loader size="sm" />
        </Center>
      ) : shown.length === 0 ? (
        <Center h={120}>
          <Text c="dimmed">{t("Home.DatabaseViewer.NoGames")}</Text>
        </Center>
      ) : (
        <Stack gap={6}>
          {shown.map((g) => (
            <GameHistoryCard
              key={g.id}
              game={g}
              owner={owner}
              favorite={isFavorite(g)}
              onToggleFavorite={() => void toggle(g)}
              onOpen={() => open(g)}
            />
          ))}
          {hasMore && (
            <Button variant="default" radius="xl" onClick={() => setVisible((v) => v + PAGE)}>
              {t("Home.DatabaseViewer.ShowMore")}
            </Button>
          )}
        </Stack>
      )}
    </Card>
  );
}
