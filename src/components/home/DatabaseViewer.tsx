import {
  ActionIcon,
  Badge,
  Button,
  Center,
  Chip,
  Group,
  Indicator,
  Loader,
  MultiSelect,
  Paper,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import {
  IconCloudDownload,
  IconDatabase,
  IconFilter,
  IconRefresh,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { useNavigate } from "@tanstack/react-router";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import type { NormalizedGame } from "@/bindings";
import { activeTabAtom, currentReportModalOpenAtom, sessionsAtom, tabsAtom } from "@/state/atoms";
import { accountEndings } from "@/utils/accounts/terminations";
import { accountSyncKey } from "@/utils/accounts/syncSettings";
import { syncingAccountsAtom, useAccountSync } from "@/utils/accounts/useAccountSync";
import { accountsWithoutGames, type StartupAccount } from "@/utils/accounts/useStartupSync";
import { useFavorites } from "@/utils/accounts/favorites";
import { gameKey } from "@/utils/accounts/retention";
import { getDatabases, query_games, type SuccessDatabaseInfo } from "@/utils/db";
import { accountOwner, playedAt, ratingChanges, resultFor } from "@/utils/gameDisplay";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { gameReportStats } from "@/utils/reports/latest";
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
import { EmptyAccounts } from "./EmptyAccounts";
import { GameRow } from "./GameRow";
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
            size="sm"
            radius="sm"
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

/** A linked account with no games on this computer yet: offers the first download. */
function MissingGames({
  account,
  onDownloaded,
}: {
  account: StartupAccount;
  onDownloaded: (file: string) => void;
}) {
  const { t } = useTranslation();
  const syncAccount = useAccountSync();
  const downloading = useAtomValue(syncingAccountsAtom).includes(
    accountSyncKey(account.type, account.title),
  );
  const download = async () => {
    try {
      await syncAccount({ ...account, database: null });
      const filename = `${account.title}_${account.type}.duckdb`.toLowerCase();
      const stored = (await getDatabases()).find(
        (d) => d.type === "success" && d.filename.toLowerCase() === filename,
      );
      if (stored) onDownloaded(stored.file);
    } catch (e) {
      notifications.show({
        color: "red",
        title: t("Home.DatabaseViewer.SyncFailed"),
        message: String(e),
      });
    }
  };
  const site = account.type === "chesscom" ? "Chess.com" : "Lichess";
  return (
    <Paper withBorder radius="md" p="lg">
      <Group justify="space-between" gap="md">
        <Stack gap={4} flex={1} miw={240}>
          <Text fw={600}>
            {account.title} · {site}
          </Text>
          <Text size="sm" c="dimmed">
            {t(
              downloading
                ? "Home.DatabaseViewer.DownloadingGames"
                : "Home.DatabaseViewer.NotDownloaded",
            )}
          </Text>
        </Stack>
        <Button
          leftSection={<IconCloudDownload size="1rem" />}
          loading={downloading}
          onClick={() => void download()}
        >
          {t("Home.DatabaseViewer.DownloadGames")}
        </Button>
      </Group>
    </Paper>
  );
}

/** The games of one database, newest first and grouped by day. */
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
  const sessions = useAtomValue(sessionsAtom);
  const missing = databases ? accountsWithoutGames(sessions, databases) : [];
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

  const setReportModal = useSetAtom(currentReportModalOpenAtom);
  const { data: endings } = useSWR(
    owner && file ? ["home-db-viewer-endings", file, data?.length ?? 0] : null,
    () => accountEndings(file!),
    { revalidateOnFocus: false, keepPreviousData: true },
  );
  // Needs the whole history: each change compares neighboring games of one speed.
  const changes = useMemo(
    () =>
      owner && loadAll
        ? ratingChanges(data ?? [], owner, accountType === "lichess")
        : new Map<number, number>(),
    [data, owner, loadAll, accountType],
  );

  /** `ply`: open at the position after that many half-moves, not at the start. */
  const open = async (game: NormalizedGame, ply?: number) => {
    await createTab({
      tab: { name: `${game.white} - ${game.black}`, type: "analysis" },
      setTabs,
      setActiveTab,
      pgn: game.moves,
      headers: game,
      gameOrigin: { kind: "database", database: file!, gameId: game.id },
      position: ply === undefined ? undefined : Array.from({ length: ply }, () => 0),
    });
    void navigate({ to: "/" });
  };

  const groups = groupByDay(games, effectiveSort === "recent" || effectiveSort === "oldest");
  let left = visible;

  return (
    <div className={classes.page}>
      <header className={classes.header}>
        <h1>{t("SideBar.Games")}</h1>
        {narrowed && !waitingStats && (
          <Badge variant="light" radius="sm">
            {t("Home.DatabaseViewer.Matches", { n: games.length })}
          </Badge>
        )}
        <Group gap="sm" ml="auto">
          <Select
            size="sm"
            w={190}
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
            size="sm"
            w={180}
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
            size="sm"
            w={190}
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
          {owner && (
            <Tooltip label={t("Home.Accounts.SyncGames")} multiline w={260}>
              <ActionIcon
                variant="default"
                size="input-sm"
                radius="sm"
                loading={syncing}
                disabled={syncing}
                onClick={() => void sync()}
                aria-label={t("Home.Accounts.SyncGames")}
              >
                <IconRefresh size="1rem" />
              </ActionIcon>
            </Tooltip>
          )}
          <Tooltip label={t("Games.ManageDatabases")}>
            <ActionIcon
              variant="default"
              size="input-sm"
              radius="sm"
              onClick={() => void navigate({ to: "/databases" })}
              aria-label={t("Games.ManageDatabases")}
            >
              <IconDatabase size="1rem" />
            </ActionIcon>
          </Tooltip>
        </Group>
      </header>
      {missing.map((account) => (
        <MissingGames
          key={`${account.type}:${account.title}`}
          account={account}
          onDownloaded={(downloaded) => {
            setStored(downloaded);
            setVisible(PAGE);
          }}
        />
      ))}
      {!databases ? (
        <Center h={120}>
          <Loader size="sm" />
        </Center>
      ) : !file && missing.length > 0 ? null : !file ? (
        <EmptyAccounts
          onAddAccount={() => void navigate({ to: "/accounts", search: { view: "add" } })}
        />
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
        <>
          {groups.map((group) => {
            const rows = group.games.slice(0, Math.max(0, left));
            left -= rows.length;
            if (rows.length === 0) return null;
            return (
              <section key={group.key} className={classes.day}>
                {group.at && <DayHeading at={group.at} games={group.games} owner={owner} />}
                <div className={classes.list}>
                  {rows.map((g) => (
                    <GameRow
                      key={g.id}
                      game={g}
                      owner={owner}
                      dated={!group.at}
                      change={changes.get(g.id) ?? null}
                      ending={endings?.(g) ?? null}
                      favorite={isFavorite(g)}
                      onToggleFavorite={() => void toggle(g)}
                      onOpen={() => void open(g)}
                      onOpenAt={(ply) => void open(g, ply)}
                      onAnalyze={() => void open(g).then(() => setReportModal(true))}
                    />
                  ))}
                </div>
              </section>
            );
          })}
          {hasMore && (
            <Button variant="default" onClick={() => setVisible((v) => v + PAGE)}>
              {t("Home.DatabaseViewer.ShowMore")}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** Games in list order, split by the local day they were played. */
function groupByDay(games: NormalizedGame[], byDay: boolean) {
  if (!byDay) return [{ key: "all", at: null as Date | null, games }];
  const out: { key: string; at: Date | null; games: NormalizedGame[] }[] = [];
  for (const g of games) {
    const at = playedAt(g);
    const key = at?.toDateString() ?? "unknown";
    const last = out.at(-1);
    if (last?.key === key) last.games.push(g);
    else out.push({ key, at, games: [g] });
  }
  return out;
}

function DayHeading({
  at,
  games,
  owner,
}: {
  at: Date;
  games: NormalizedGame[];
  owner: string | null;
}) {
  const { t, i18n } = useTranslation();
  const now = new Date();
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const ago = day(now) - day(at);
  const name =
    ago === 0 || ago === 1
      ? new Intl.RelativeTimeFormat(i18n.language, { numeric: "auto" }).format(-ago, "day")
      : at.toLocaleDateString(i18n.language, {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: at.getFullYear() === now.getFullYear() ? undefined : "numeric",
        });
  const results = games.map((g) => resultFor(g, owner));
  const of = (r: string) => results.filter((x) => x === r).length;
  const parts = [
    games.length === 1 ? t("Games.OneGame") : t("Games.GameCount", { n: games.length }),
    of("win") > 0 && t("Stats.Won", { n: of("win") }),
    of("draw") > 0 && t("Stats.Drawn", { n: of("draw") }),
    of("loss") > 0 && t("Stats.Lost", { n: of("loss") }),
  ].filter(Boolean);
  return (
    <div className={classes.dayHeading}>
      <h2>{name.charAt(0).toUpperCase() + name.slice(1)}</h2>
      <span>{parts.join(", ")}</span>
    </div>
  );
}
