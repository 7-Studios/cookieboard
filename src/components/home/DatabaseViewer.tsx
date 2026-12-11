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
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconRefresh, IconStar, IconStarFilled } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { useNavigate } from "@tanstack/react-router";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR, { useSWRConfig } from "swr";
import type { NormalizedGame } from "@/bindings";
import {
  GameDate,
  GameFooter,
  MiniBoard,
  PlayerLine,
  ResultCell,
  TimeControl,
  useGameMeta,
} from "@/components/databases/gameCard/GameParts";
import { activeTabAtom, sessionsAtom, tabsAtom } from "@/state/atoms";
import { useAccountSync } from "@/utils/accounts/useAccountSync";
import { FAVORITE_YELLOW, useFavorites } from "@/utils/accounts/favorites";
import { gameKey } from "@/utils/accounts/retention";
import { getDatabases, query_games, type SuccessDatabaseInfo } from "@/utils/db";
import { accountOwner } from "@/utils/gameDisplay";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { nonZeroCounts, playerSide } from "@/utils/reports/counts";
import { useGameReportStats } from "@/utils/reports/latest";
import { createTab } from "@/utils/tabs";
import classes from "./DatabaseViewer.module.css";

const viewerDatabaseAtom = atomWithStorage<string | null>("home-db-viewer-database", null);
const viewerSortAtom = atomWithStorage<"recent" | "favorites">("home-db-viewer-sort", "recent");

const PAGE = 20;
/** Databases up to this size are loaded whole, so "favorites first" can sort them. */
const LOAD_ALL_MAX = 5000;

/**
 * Accuracy of each player from the game's newest Stockfish report, one chip per
 * player line in a fixed-width column (empty without a report, so rows line up).
 */
function AccuracyColumn({ game }: { game: NormalizedGame }) {
  const stats = useGameReportStats(game);
  return (
    <div className={classes.accuracy}>
      {(["white", "black"] as const).map((color) => (
        <span
          key={color}
          className={`${classes.accuracyChip} ${stats ? (color === "white" ? classes.chipWhite : classes.chipBlack) : ""}`}
        >
          {stats ? stats[color].accuracy.toFixed(1) : null}
        </span>
      ))}
    </div>
  );
}

/**
 * Move categories of the account owner from the game's newest Stockfish report:
 * icon + count for each category with moves, in Game Review order. Nothing when
 * there is no report or the owner did not play this game.
 */
function ClassificationStrip({ game, owner }: { game: NormalizedGame; owner: string | null }) {
  const { t } = useTranslation();
  const stats = useGameReportStats(game);
  const side = playerSide(game, owner);
  if (!stats || !side) return null;
  const items = nonZeroCounts(stats[side].counts);
  if (items.length === 0) return null;
  return (
    <div className={classes.classifications}>
      {items.map(({ classification, count }) => (
        <Tooltip
          key={classification}
          label={t(`Classification.${classification}`)}
          withArrow
          openDelay={200}
        >
          <span className={classes.classification}>
            <ClassificationIcon classification={classification} size={16} title={false} />
            {count}
          </span>
        </Tooltip>
      ))}
    </div>
  );
}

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
  const chessCom = /chess.com/i.test(game.site);
  return (
    <UnstyledButton className={classes.card} onClick={onOpen}>
      <MiniBoard fen={final?.fen ?? game.fen} />
      <TimeControl tc={game.time_control} />
      <div className={classes.players}>
        <PlayerLine name={game.white} rating={game.white_elo} color="white" chessCom={chessCom} />
        <PlayerLine name={game.black} rating={game.black_elo} color="black" chessCom={chessCom} />
      </div>
      <AccuracyColumn game={game} />
      <ResultCell game={game} owner={owner} />
      <GameDate date={game.date} />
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
      <div className={classes.meta}>
        <GameFooter
          opening={opening}
          plies={game.ply_count}
          ending={final?.ending}
          className={classes.footer}
        />
        <ClassificationStrip game={game} owner={owner} />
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

  // Sync for account databases (<user>_chesscom / <user>_lichess), like Accounts.
  const { mutate } = useSWRConfig();
  const sessions = useAtomValue(sessionsAtom);
  const syncAccount = useAccountSync();
  const [syncing, setSyncing] = useState(false);
  const accountType = file ? (/_lichess.(duckdb|db3)$/i.test(file) ? "lichess" : "chesscom") : null;
  const sync = async () => {
    if (!owner || !accountType || !database) return;
    setSyncing(true);
    try {
      const token = sessions.find((s) => s.lichess?.username?.toLowerCase() === owner.toLowerCase())
        ?.lichess?.accessToken;
      await syncAccount({ type: accountType, title: owner, database, token });
      // Refresh the database list and this viewer (and the cards' report stats).
      await mutate("databases");
      await mutate((key) => Array.isArray(key) && key[0] === "home-db-viewer");
    } catch (e) {
      notifications.show({
        color: "red",
        title: t("Home.DatabaseViewer.SyncFailed"),
        message: String(e),
      });
    } finally {
      setSyncing(false);
    }
  };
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
          {owner && (
            <Tooltip label={t("Home.Accounts.SyncGames")} multiline w={260}>
              <ActionIcon
                variant="default"
                radius="xl"
                size="md"
                loading={syncing}
                disabled={syncing}
                onClick={() => void sync()}
                aria-label={t("Home.Accounts.SyncGames")}
              >
                <IconRefresh size="1rem" />
              </ActionIcon>
            </Tooltip>
          )}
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
