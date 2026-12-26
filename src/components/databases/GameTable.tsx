import { ActionIcon, Button, Center, Group, Text, Tooltip } from "@mantine/core";
import { IconStar, IconStarFilled } from "@tabler/icons-react";
import { useDebouncedValue, useHotkeys } from "@mantine/hooks";
import { useNavigate } from "@tanstack/react-router";
import { useAtom, useSetAtom } from "jotai";
import { DataTable } from "mantine-datatable";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { useStore } from "zustand";
import type { GameSort, NormalizedGame } from "@/bindings";
import { activeTabAtom, tabsAtom } from "@/state/atoms";
import { FAVORITE_YELLOW, useFavorites } from "@/utils/accounts/favorites";
import { accountOwner, moveCount } from "@/utils/gameDisplay";
import {
  GameDate,
  GameFooter,
  PlayerLine,
  ResultCell,
  TimeControl,
  useGameMeta,
} from "./gameCard/GameParts";
import { getDatabases, query_games } from "@/utils/db";
import { createTab } from "@/utils/tabs";
import { DatabaseViewStateContext } from "./DatabaseViewStateContext";
import GameCard from "./GameCard";
import GridLayout from "./GridLayout";
import { GameFilters } from "./GameFilters";
import classes from "./styles.module.css";
import { useGameCollection } from "./useGameCollection";

/** Opening name and visible ending of a row (computed per visible game). */
function OpeningCell({ game }: { game: NormalizedGame }) {
  const { final, opening } = useGameMeta(game);
  return <GameFooter opening={opening} plies={null} ending={final?.ending} />;
}

/** The favorites filter loads every game, so it is only offered for small databases. */
const FAVORITES_FILTER_MAX = 5000;

function GameTable() {
  const { t } = useTranslation();
  const store = useContext(DatabaseViewStateContext)!;

  const file = useStore(store, (s) => s.database?.file)!;
  const owner = accountOwner(file ?? "");
  const initialTotalCount = useStore(store, (s) => s.database?.game_count);
  const { data: databases } = useSWR(file ? "databases" : null, getDatabases);
  const database = databases?.find((database) => database.file === file);
  const totalCount = database?.type === "success" ? database.game_count : initialTotalCount;
  const query = useStore(store, (s) => s.games.query);
  const setQuery = useStore(store, (s) => s.setGamesQuery);
  const selectedGame = useStore(store, (s) => s.games.selectedGame);
  const setSelectedGame = useStore(store, (s) => s.setGamesSelectedGame);

  const navigate = useNavigate();

  const [, setTabs] = useAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);

  const [debouncedQuery] = useDebouncedValue(query, 200);
  const { data, error, isLoading, mutate } = useSWR(["games", file, debouncedQuery], () =>
    query_games(file, debouncedQuery),
  );

  const pageGames = data?.data ?? [];

  // Favorites: a star per game and a filter (loads up to FAVORITES_FILTER_MAX games).
  const { isFavorite, toggle, favorites } = useFavorites(file);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const canFilterFavorites = (totalCount ?? Number.POSITIVE_INFINITY) <= FAVORITES_FILTER_MAX;
  const showFavorites = onlyFavorites && canFilterFavorites;
  const { data: favoriteGames } = useSWR(
    showFavorites ? ["favorite-games", file, debouncedQuery, [...favorites].join("\n")] : null,
    async () =>
      (
        await query_games(file, {
          ...debouncedQuery,
          options: { ...debouncedQuery.options!, page: 1, pageSize: FAVORITES_FILTER_MAX },
        })
      ).data.filter(isFavorite),
  );
  const games = showFavorites ? (favoriteGames ?? []) : pageGames;
  // Fresh row objects each render (25 rows): the table then redraws the stars.
  const tableRecords = games.map((g) => ({ ...g }));
  const count = showFavorites ? games.length : data?.count;
  const collection = useGameCollection(
    file,
    query,
    games,
    isLoading || query !== debouncedQuery,
    () => {
      setSelectedGame(undefined);
      setQuery({ ...query, options: { ...query.options!, page: 1 } });
    },
    count,
  );

  useHotkeys([
    [
      "ArrowUp",
      () => {
        setSelectedGame(
          selectedGame === undefined || selectedGame === null
            ? undefined
            : selectedGame === 0
              ? 0
              : selectedGame - 1,
        );
      },
    ],
    [
      "ArrowDown",
      () => {
        setSelectedGame(
          selectedGame === undefined || selectedGame === null
            ? 0
            : selectedGame === games.length - 1
              ? games.length - 1
              : selectedGame + 1,
        );
      },
    ],
  ]);

  return (
    <GridLayout
      compactSearch
      search={
        <GameFilters
          actions={
            <Group gap="xs" wrap="nowrap">
              {collection.toolbar}
              <Tooltip
                label={
                  canFilterFavorites
                    ? t("Databases.Favorites.Filter")
                    : t("Databases.Favorites.TooBig")
                }
              >
                <Button
                  size="compact-sm"
                  variant={showFavorites ? "light" : "default"}
                  color={showFavorites ? "yellow" : undefined}
                  disabled={!canFilterFavorites}
                  leftSection={
                    showFavorites ? (
                      <IconStarFilled size="0.9rem" color={FAVORITE_YELLOW} />
                    ) : (
                      <IconStar size="0.9rem" />
                    )
                  }
                  onClick={() => {
                    setSelectedGame(undefined);
                    setOnlyFavorites((v) => !v);
                  }}
                >
                  {t("Databases.Favorites.Title")}
                </Button>
              </Tooltip>
            </Group>
          }
          query={query}
          setQuery={setQuery}
          file={file}
          totalCount={totalCount}
          matchingCount={count ?? undefined}
          loading={isLoading || query !== debouncedQuery}
        />
      }
      table={
        <DataTable<NormalizedGame>
          {...collection.selectionProps}
          withTableBorder
          highlightOnHover
          // New row objects when favorites change, so the table re-renders the stars.
          records={tableRecords}
          fetching={isLoading}
          onRowDoubleClick={({ record }) => {
            void createTab({
              tab: {
                name: `${record.white} - ${record.black}`,
                type: "analysis",
              },
              setTabs,
              setActiveTab,
              pgn: record.moves,
              headers: record,
              gameOrigin: {
                kind: "database",
                database: file,
                gameId: record.id,
              },
            });
            void navigate({ to: "/" });
          }}
          columns={[
            {
              accessor: "favorite",
              title: "",
              width: 40,
              render: (game) => {
                const fav = isFavorite(game);
                return (
                  <ActionIcon
                    variant="subtle"
                    color={fav ? "yellow" : "gray"}
                    aria-label={t(fav ? "Databases.Favorites.Remove" : "Databases.Favorites.Add")}
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggle(game);
                    }}
                  >
                    {fav ? (
                      <IconStarFilled size="1rem" color={FAVORITE_YELLOW} />
                    ) : (
                      <IconStar size="1rem" />
                    )}
                  </ActionIcon>
                );
              },
            },
            {
              accessor: "time_control",
              title: "",
              width: 72,
              render: (game) => <TimeControl tc={game.time_control} />,
            },
            {
              accessor: "white",
              title: t("Databases.Columns.Players"),
              width: 210,
              render: (game) => (
                <div className={classes.players}>
                  <PlayerLine
                    name={game.white}
                    rating={game.white_elo}
                    color="white"
                    chessCom={/chess.com/i.test(game.site)}
                  />
                  <PlayerLine
                    name={game.black}
                    rating={game.black_elo}
                    color="black"
                    chessCom={/chess.com/i.test(game.site)}
                  />
                </div>
              ),
            },
            {
              accessor: "result",
              title: t("Databases.Columns.Result"),
              width: 90,
              render: (game) => <ResultCell game={game} owner={owner} />,
            },
            {
              accessor: "event",
              title: t("Databases.Columns.Opening"),
              width: 180,
              ellipsis: true,
              render: (game) => <OpeningCell game={game} />,
            },
            {
              accessor: "ply_count",
              title: t("Databases.Columns.Moves"),
              sortable: true,
              width: 80,
              render: ({ ply_count }) => moveCount(ply_count) ?? "–",
            },
            {
              accessor: "date",
              title: t("Databases.Columns.Date"),
              sortable: true,
              width: 110,
              render: ({ date }) => <GameDate date={date} />,
            },
          ]}
          rowClassName={(_, i) => (i === selectedGame ? classes.selected : "")}
          noRecordsText={
            error
              ? `${t("Common.Error")}: ${error instanceof Error ? error.message : String(error)}`
              : t("Home.Databases.Empty.Title")
          }
          totalRecords={count!}
          recordsPerPage={
            showFavorites ? Math.max(1, games.length) : (query.options?.pageSize ?? 25)
          }
          page={showFavorites ? 1 : (query.options?.page ?? 1)}
          onPageChange={(page) =>
            setQuery({
              ...query,
              options: {
                ...query.options!,
                page,
              },
            })
          }
          onRecordsPerPageChange={(value) =>
            setQuery({
              ...query,
              options: { ...query.options!, pageSize: value },
            })
          }
          sortStatus={{
            columnAccessor: query.options?.sort || "date",
            direction: query.options?.direction || "desc",
          }}
          onSortStatusChange={(value) =>
            setQuery({
              ...query,
              options: {
                ...query.options!,
                sort: value.columnAccessor as GameSort,
                direction: value.direction,
              },
            })
          }
          recordsPerPageOptions={[10, 25, 50]}
          onRowClick={({ index }) => {
            setSelectedGame(index);
          }}
        />
      }
      preview={
        selectedGame !== undefined && selectedGame !== null && games[selectedGame] ? (
          <GameCard game={games[selectedGame]} file={file} mutate={mutate} />
        ) : (
          <Center h="100%">
            <Text>{t("Databases.Game.NoSelection")}</Text>
          </Center>
        )
      }
    />
  );
}

export default GameTable;
