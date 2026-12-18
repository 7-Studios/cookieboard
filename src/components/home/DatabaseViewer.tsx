import {
  ActionIcon,
  Badge,
  Button,
  Card,
  Center,
  Chip,
  Group,
  Indicator,
  Loader,
  MultiSelect,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconFilter,
  IconRefresh,
  IconSearch,
  IconStar,
  IconStarFilled,
  IconX,
} from "@tabler/icons-react";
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
import { gameReportStats, useGameReportStats } from "@/utils/reports/latest";
import { CLASSIFICATIONS, type Classification } from "@/utils/classification/types";
import type { Speed } from "@/utils/gameDisplay";
import {
  activeFilterCount,
  applyViewer,
  matchesPlayer,
  NO_FILTERS,
  needsStats,
  OWNER_SORTS,
  type ViewerFilters,
  type ViewerSort,
  VIEWER_SORTS,
} from "@/utils/viewerFilters";
import { createTab } from "@/utils/tabs";
import classes from "./DatabaseViewer.module.css";

const viewerDatabaseAtom = atomWithStorage<string | null>("home-db-viewer-database", null);
const viewerSortAtom = atomWithStorage<ViewerSort>("home-db-viewer-sort", "recent");
const viewerFiltersAtom = atomWithStorage<ViewerFilters>("home-db-viewer-filters", NO_FILTERS);

const SPEEDS: Speed[] = ["bullet", "blitz", "rapid", "classical", "daily"];

/** Report stats of many games, a few at a time (shared cache with the cards). */
async function loadAllStats(games: NormalizedGame[]) {
  const out = new Map<number, Awaited<ReturnType<typeof gameReportStats>>>();
  const queue = [...games];
  const worker = async () => {
    for (let g = queue.shift(); g; g = queue.shift()) {
      try {
        out.set(g.id, await gameReportStats(g));
      } catch {
        out.set(g.id, null);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}

/** Filters popover: result, color, pace, move types, analyzed only. */
function FiltersButton({
  filters,
  onChange,
  hasOwner,
  disabled,
}: {
  filters: ViewerFilters;
  onChange: (f: ViewerFilters) => void;
  hasOwner: boolean;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const count = activeFilterCount(filters);
  const set = (patch: Partial<ViewerFilters>) => onChange({ ...filters, ...patch });
  return (
    <Popover width={320} position="bottom-end" shadow="md" withArrow>
      <Popover.Target>
        <Indicator label={count} size={16} disabled={count === 0} offset={4}>
          <Button
            size="xs"
            variant={count ? "light" : "default"}
            leftSection={<IconFilter size="0.9rem" />}
            disabled={disabled}
          >
            {t("Home.DatabaseViewer.Filters")}
          </Button>
        </Indicator>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="sm">
          <Stack gap={4}>
            <Text size="xs" fw={600} c="dimmed">
              {t("Home.DatabaseViewer.Filter.Result")}
            </Text>
            <SegmentedControl
              size="xs"
              fullWidth
              disabled={!hasOwner}
              value={filters.result}
              onChange={(v) => set({ result: v as ViewerFilters["result"] })}
              data={[
                { value: "all", label: t("Home.DatabaseViewer.Filter.All") },
                { value: "win", label: t("Databases.Result.win") },
                { value: "draw", label: t("Databases.Result.draw") },
                { value: "loss", label: t("Databases.Result.loss") },
              ]}
            />
          </Stack>
          <Stack gap={4}>
            <Text size="xs" fw={600} c="dimmed">
              {t("Home.DatabaseViewer.Filter.Color")}
            </Text>
            <SegmentedControl
              size="xs"
              fullWidth
              disabled={!hasOwner}
              value={filters.color}
              onChange={(v) => set({ color: v as ViewerFilters["color"] })}
              data={[
                { value: "all", label: t("Home.DatabaseViewer.Filter.All") },
                { value: "white", label: t("Home.DatabaseViewer.Filter.White") },
                { value: "black", label: t("Home.DatabaseViewer.Filter.Black") },
              ]}
            />
          </Stack>
          <Stack gap={4}>
            <Text size="xs" fw={600} c="dimmed">
              {t("Home.DatabaseViewer.Filter.Pace")}
            </Text>
            <Chip.Group
              multiple
              value={filters.speeds}
              onChange={(v) => set({ speeds: v as Speed[] })}
            >
              <Group gap={6}>
                {SPEEDS.map((speed) => (
                  <Chip key={speed} value={speed} size="xs">
                    {t(`Databases.Speed.${speed}`)}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </Stack>
          <MultiSelect
            size="xs"
            label={t("Home.DatabaseViewer.Filter.Moves")}
            description={t(
              hasOwner
                ? "Home.DatabaseViewer.Filter.MovesMine"
                : "Home.DatabaseViewer.Filter.MovesAny",
            )}
            placeholder={t("Home.DatabaseViewer.Filter.MovesPlaceholder")}
            clearable
            value={filters.moves}
            onChange={(v) => set({ moves: v as Classification[] })}
            data={CLASSIFICATIONS.map((c) => ({ value: c, label: t(`Classification.${c}`) }))}
            renderOption={({ option }) => (
              <Group gap={8} wrap="nowrap">
                <ClassificationIcon
                  classification={option.value as Classification}
                  size={16}
                  title={false}
                />
                {option.label}
              </Group>
            )}
            comboboxProps={{ withinPortal: false }}
          />
          <Switch
            size="sm"
            label={t("Home.DatabaseViewer.Filter.Analyzed")}
            checked={filters.analyzed}
            onChange={(e) => set({ analyzed: e.currentTarget.checked })}
          />
          <Button
            size="xs"
            variant="subtle"
            disabled={count === 0}
            onClick={() => onChange(NO_FILTERS)}
          >
            {t("Home.DatabaseViewer.Filter.Clear")}
          </Button>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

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
  const [search, setSearch] = useState("");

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

  const [storedFilters, setFilters] = useAtom(viewerFiltersAtom);
  // Older saved settings may miss fields.
  const filters: ViewerFilters = { ...NO_FILTERS, ...storedFilters };
  // Owner-only orders and filters fall back when the database has no owner.
  const effectiveSort: ViewerSort = !loadAll
    ? "recent"
    : !owner && OWNER_SORTS.has(sort)
      ? "recent"
      : VIEWER_SORTS.includes(sort)
        ? sort
        : "recent";
  const effectiveFilters: ViewerFilters = !loadAll
    ? NO_FILTERS
    : owner
      ? filters
      : { ...filters, result: "all", color: "all" };
  const withStats = needsStats(effectiveSort, effectiveFilters);
  const { data: stats, isLoading: statsLoading } = useSWR(
    withStats && data ? ["home-db-viewer-stats", file, data.length, data[0]?.id ?? 0] : null,
    () => loadAllStats(data ?? []),
    { revalidateOnFocus: false },
  );

  const games = useMemo(
    () =>
      applyViewer(data ?? [], {
        sort: effectiveSort,
        filters: effectiveFilters,
        owner,
        stats: (g) => stats?.get(g.id),
        isFavorite: (g) => favorites.has(gameKey(g)),
      }).filter((g) => matchesPlayer(g, search)),
    // effectiveFilters is rebuilt each render; its JSON is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, effectiveSort, JSON.stringify(effectiveFilters), owner, stats, favorites, search],
  );
  const narrowed = activeFilterCount(effectiveFilters) > 0 || search.trim() !== "";
  const waitingStats = withStats && statsLoading && !stats;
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
        <Group gap="xs">
          <Text fw={600} size="lg">
            {t("Home.DatabaseViewer.Title")}
          </Text>
          {narrowed && !waitingStats && (
            <Badge variant="light" radius="sm">
              {t("Home.DatabaseViewer.Matches", { n: games.length })}
            </Badge>
          )}
        </Group>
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
          <TextInput
            size="xs"
            w={200}
            leftSection={<IconSearch size="0.9rem" />}
            placeholder={t("Home.DatabaseViewer.SearchPlayer")}
            aria-label={t("Home.DatabaseViewer.SearchPlayer")}
            value={search}
            onChange={(e) => {
              setSearch(e.currentTarget.value);
              setVisible(PAGE);
            }}
            rightSection={
              search ? (
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="gray"
                  onClick={() => setSearch("")}
                  aria-label={t("Home.DatabaseViewer.ClearSearch")}
                >
                  <IconX size="0.8rem" />
                </ActionIcon>
              ) : null
            }
          />
          <Select
            size="xs"
            w={240}
            allowDeselect={false}
            aria-label={t("Home.DatabaseViewer.SortBy")}
            value={effectiveSort}
            onChange={(v) => {
              setSort((v ?? "recent") as ViewerSort);
              setVisible(PAGE);
            }}
            data={VIEWER_SORTS.map((value) => ({
              value,
              label: t(`Home.DatabaseViewer.Sort.${value}`),
              disabled: value !== "recent" && (!loadAll || (OWNER_SORTS.has(value) && !owner)),
            }))}
          />
          <FiltersButton
            filters={filters}
            onChange={(f) => {
              setFilters(f);
              setVisible(PAGE);
            }}
            hasOwner={!!owner}
            disabled={!loadAll}
          />
        </Group>
      </Group>
      {!file ? (
        <Center h={120}>
          <Text c="dimmed">{t("Home.DatabaseViewer.NoDatabases")}</Text>
        </Center>
      ) : (isLoading && !data) || waitingStats ? (
        <Center h={120}>
          <Stack align="center" gap={6}>
            <Loader size="sm" />
            {waitingStats && (
              <Text size="xs" c="dimmed">
                {t("Home.DatabaseViewer.LoadingStats")}
              </Text>
            )}
          </Stack>
        </Center>
      ) : shown.length === 0 ? (
        <Center h={120}>
          <Text c="dimmed">
            {(data?.length ?? 0) > 0
              ? t("Home.DatabaseViewer.NoMatches")
              : t("Home.DatabaseViewer.NoGames")}
          </Text>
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
