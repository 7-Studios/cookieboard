import {
  ActionIcon,
  Button,
  Group,
  Indicator,
  NumberInput,
  Paper,
  Popover,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  TextInput,
  Tooltip,
} from "@mantine/core";
import {
  IconAdjustmentsHorizontal,
  IconChessKing,
  IconInfoCircle,
  IconRefresh,
  IconUsers,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  accountGames,
  groups,
  recentGames,
  type AccountSource,
  type Game,
} from "@/utils/accounts/stats";
import { useNavigate, useSearch } from "@tanstack/react-router";
import useSWR from "swr";
import { useAtomValue } from "jotai";
import { reportAccuracies } from "@/utils/accounts/accuracy";
import { analysisProgressAtom } from "@/utils/accounts/analysisSettings";
import { detectTilt, flagged } from "@/utils/accounts/tilt";
import { tiltContext } from "@/utils/accounts/weaknesses";
import { StatsTilt, tiltOverridesAtom } from "./PersonalCardPanels/StatsTilt";
import { Heading } from "./PersonalCardPanels/StatsHeading";
import { StatsAccuracy } from "./PersonalCardPanels/StatsAccuracy";
import { Activity } from "./PersonalCardPanels/StatsActivity";
import { Ratings, Performance } from "./PersonalCardPanels/StatsRatings";
import { Results, Ranking, TimeControls } from "./PersonalCardPanels/StatsResults";
import { StatsOverview } from "./PersonalCardPanels/StatsOverview";
import { StatsWeaknesses } from "./PersonalCardPanels/StatsWeaknesses";
import { StatsDNA } from "./PersonalCardPanels/StatsDNA";
import { StatsTime } from "./PersonalCardPanels/StatsTime";
import OpeningsPanel from "./PersonalCardPanels/OpeningsPanel";
import { AnalysisCoverage } from "./AnalysisCoverage";
import css from "./AccountStats.module.css";

/** Stats views, grouped so the top bar stays short. The view id is kept in the URL. */
const SECTIONS = [
  { id: "overview", views: ["overview"] },
  { id: "progress", views: ["ratings", "activity"] },
  { id: "openings", views: ["openings"] },
  { id: "play", views: ["weak", "dna", "time", "tilt"] },
];
const VIEWS = SECTIONS.flatMap((s) => s.views);

export default function AccountStats({
  sources,
  name,
  players,
  setName,
  onRefresh,
  refreshing,
  onAccounts,
}: {
  sources: AccountSource[];
  name: string;
  players: string[];
  setName: (name: string) => void;
  /** Downloads the player's new games. */
  onRefresh: () => void;
  refreshing: boolean;
  /** Opens the accounts and the background analysis settings. */
  onAccounts: () => void;
}) {
  const { t } = useTranslation();
  const [account, setAccount] = useState("all");
  const [speed, setSpeed] = useState("all");
  const [period, setPeriod] = useState("all");
  const [quantity, setQuantity] = useState("100");
  const [custom, setCustom] = useState<number | string>(100);
  const limit = quantity === "all" ? null : Number(quantity === "custom" ? custom : quantity);
  const [side, setSide] = useState("all");
  // The view lives in the URL so the back button returns to it.
  const navigate = useNavigate();
  const requested = useSearch({ from: "/accounts" }).view ?? "overview";
  const tab = VIEWS.includes(requested) ? requested : "overview";
  const section = SECTIONS.find((g) => g.views.includes(tab))!;
  const viewLabels: Record<string, string> = {
    overview: t("Home.Personal.Overview"),
    ratings: t("Home.Personal.Ratings"),
    activity: t("Home.Personal.Activity"),
    openings: t("Home.Personal.Openings"),
    weak: t("Weak.Tab"),
    dna: t("DNA.Title"),
    time: t("Time.Tab"),
    tilt: t("Tilt.Tab"),
  };
  const sectionLabels: Record<string, string> = {
    overview: t("Home.Personal.Overview"),
    progress: t("Stats.Progress"),
    openings: t("Home.Personal.Openings"),
    play: t("Stats.YourPlay"),
  };
  const setTab = (view: string) =>
    void navigate({ to: "/accounts", search: (prev) => ({ ...prev, view }) });
  const [pool, setPool] = useState("");
  const all = useMemo(() => accountGames(sources), [sources]);
  const file = sources.some((s) => s.file === account) ? account : "all";
  const available = useMemo(
    () => all.filter((g) => file === "all" || g.file === file),
    [all, file],
  );
  const speeds = useMemo(() => groups(available, (g) => g.speed), [available]);
  const control = speeds.some((s) => s.name === speed) ? speed : "all";
  const [today] = useState(() => Date.now());
  const since = new Date(today);
  since.setHours(0, 0, 0, 0);
  if (period !== "all") since.setDate(since.getDate() - Number(period) + 1);
  const cutoff = since.getTime();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const from = start ? Date.parse(start + "T00:00:00") : null;
  const to = end ? Date.parse(end + "T23:59:59") : null;
  const periodGames = useMemo(
    () =>
      available.filter(
        (g) =>
          (control === "all" || control === g.speed) &&
          (period === "all" || g.at >= cutoff) &&
          (from === null || g.at >= from) &&
          (to === null || g.at <= to),
      ),
    [available, control, period, cutoff, from, to],
  );
  const [exclude, setExclude] = useState(false);
  const overrides = useAtomValue(tiltOverridesAtom);
  // Reload as the background queue finishes each report, keeping the numbers on screen meanwhile.
  const { coverage } = useAtomValue(analysisProgressAtom);
  const done = Object.values(coverage).reduce((n, c) => n + c.done, 0);
  const { data: scores, error } = useSWR(
    ["accountAccuracy", all.map((g) => g.report_hash), done],
    () => reportAccuracies(all),
    { revalidateOnFocus: false, keepPreviousData: true },
  );
  // Freeze the selected window before excluding flags. Older games must not silently replace them.
  const windowGames = useMemo(
    () => new Set(recentGames(periodGames, side, limit)),
    [periodGames, side, limit],
  );
  const assessed = useMemo(() => detectTilt(all, scores ?? new Map()), [all, scores]);
  const rows = useMemo(
    () => assessed.filter((r) => windowGames.has(r.game)),
    [assessed, windowGames],
  );
  const games = useMemo(
    () => rows.filter((r) => !exclude || !flagged(r, overrides)).map((r) => r.game),
    [rows, exclude, overrides],
  );
  const flaggedCount = rows.filter((r) => flagged(r, overrides)).length;
  const context = useMemo(
    () =>
      tiltContext(
        all,
        new Set(assessed.filter((r) => flagged(r, overrides)).map((r) => r.game)),
        // Probable tilt or marked by hand: every error of the game counts as tilt.
        new Set(
          assessed
            .filter((r) => overrides[r.key] ?? (r.level === "likely" || r.level === "very"))
            .map((r) => r.game),
        ),
      ),
    [all, assessed, overrides],
  );
  // The same number of games just before the selected window, for trends.
  const previous = useMemo(() => {
    if (limit === null || !limit) return null;
    const wider = recentGames(periodGames, side, limit * 2);
    const before = wider.slice(0, Math.max(0, wider.length - windowGames.size));
    if (before.length < Math.min(limit, 20)) return null;
    return before.filter(
      (g) => !exclude || !["flagged", "possible"].includes(context.get(g) ?? ""),
    );
  }, [periodGames, side, limit, windowGames, exclude, context]);
  const pools = useMemo(() => groups(games, (g) => JSON.stringify([g.file, g.speed])), [games]);
  const selected = pools.find((p) => p.name === pool) ?? pools[0];
  const filtered =
    period !== "all" || !!start || !!end || side !== "all" || exclude || quantity === "custom";
  const speedLabel = (s: string) =>
    ({
      blitz: t("TimeControl.Blitz"),
      rapid: t("TimeControl.Rapid"),
      bullet: t("TimeControl.Bullet"),
      ultra_bullet: t("TimeControl.UltraBullet"),
      classical: t("TimeControl.Classical"),
      correspondence: t("TimeControl.Correspondence"),
      daily: t("Home.Personal.Daily"),
    })[s] ?? t("Common.Unknown");
  const poolLabel = (g: Game) => [g.site, g.player, speedLabel(g.speed)].join(" · ");
  // The rating card shows every speed, whatever the game limit above.
  const accounts = new Set(available.map((g) => g.file)).size;
  const ratingPools = groups(
    available.filter((g) => g.speed !== "unknown" && (control === "all" || g.speed === control)),
    (g) => JSON.stringify([g.file, g.speed]),
  ).map(({ name, games }) => ({
    name,
    games,
    label:
      accounts > 1
        ? `${speedLabel(games[0].speed)} · ${games[0].site}`
        : speedLabel(games[0].speed),
  }));
  const ratingPanel = selected && (
    <Paper withBorder className={css.card}>
      <Group justify="space-between">
        <Heading icon={<IconChessKing />}>
          {t("Stats.Performance")}
          <Tooltip multiline w={300} label={t("Stats.PerformanceHint")}>
            <IconInfoCircle size={16} tabIndex={0} />
          </Tooltip>
        </Heading>
        {pools.length > 1 ? (
          <Select
            aria-label={t("Home.Personal.Ratings")}
            size="xs"
            w={285}
            allowDeselect={false}
            data={pools.map((p) => ({ value: p.name, label: poolLabel(p.games[0]) }))}
            value={selected.name}
            onChange={(v) => setPool(v ?? "")}
          />
        ) : (
          <small>{poolLabel(selected.games[0])}</small>
        )}
      </Group>
      <Performance games={selected.games} side={side} />
    </Paper>
  );
  return (
    <div className={css.dashboard}>
      <header>
        <div className={css.top}>
          <h1>{t("Stats.Title")}</h1>
          <div className={css.filters}>
            {(players.length > 1 || sources.length === 1) && (
              <Select
                aria-label={t("Home.Accounts.PlayerName")}
                data={players}
                value={name}
                onChange={(v) => v && setName(v)}
                allowDeselect={false}
              />
            )}
            {sources.length > 1 && (
              <Select
                aria-label={t("Home.Personal.Account")}
                allowDeselect={false}
                value={file}
                onChange={(v) => {
                  setAccount(v ?? "all");
                  setSpeed("all");
                }}
                data={[
                  { value: "all", label: t("Home.Personal.AllAccounts") },
                  ...sources.map((s) => ({ value: s.file, label: s.site + " · " + s.player })),
                ]}
              />
            )}
            <Select
              aria-label={t("Board.Database.TimeControl")}
              allowDeselect={false}
              value={control}
              onChange={(v) => setSpeed(v ?? "all")}
              data={[
                { value: "all", label: t("Stats.AllSpeeds") },
                ...speeds.map((s) => ({ value: s.name, label: speedLabel(s.name) })),
              ]}
            />
            <Select
              aria-label={t("Stats.GameLimit")}
              value={quantity}
              allowDeselect={false}
              onChange={(v) => setQuantity(v ?? "all")}
              data={[
                { value: "all", label: t("Stats.AllGames") },
                ...[50, 100, 200, 300, 500, 1000].map((n) => ({
                  value: String(n),
                  label: t("Stats.LastGames", { n }),
                })),
                { value: "custom", label: t("Stats.CustomLimit") },
              ]}
            />
            <Popover width={320} position="bottom-end" shadow="md">
              <Popover.Target>
                <Indicator disabled={!filtered} size={9} offset={5}>
                  <ActionIcon
                    variant="default"
                    size="input-sm"
                    radius="sm"
                    aria-label={t("Stats.MoreFilters")}
                    title={t("Stats.MoreFilters")}
                  >
                    <IconAdjustmentsHorizontal size={18} />
                  </ActionIcon>
                </Indicator>
              </Popover.Target>
              <Popover.Dropdown>
                <Stack gap="sm">
                  {quantity === "custom" && (
                    <NumberInput
                      label={t("Stats.GameLimit")}
                      min={1}
                      max={Number.MAX_SAFE_INTEGER}
                      allowDecimal={false}
                      allowNegative={false}
                      allowLeadingZeros={false}
                      value={custom}
                      onChange={setCustom}
                      onBlur={() => {
                        if (!Number(custom)) setCustom(100);
                      }}
                    />
                  )}
                  <Select
                    label={t("Common.Date")}
                    value={period}
                    allowDeselect={false}
                    comboboxProps={{ withinPortal: false }}
                    onChange={(v) => setPeriod(v ?? "all")}
                    data={[
                      { value: "all", label: t("Home.Personal.AllTime") },
                      ...[7, 30, 90].map((count) => ({
                        value: String(count),
                        label: t("Home.Personal.Days", { count }),
                      })),
                      { value: "365", label: t("Home.Personal.OneYear") },
                    ]}
                  />
                  <Group grow>
                    <TextInput
                      type="date"
                      label={t("Common.StartDate")}
                      value={start}
                      max={end || undefined}
                      onChange={(e) => setStart(e.currentTarget.value)}
                    />
                    <TextInput
                      type="date"
                      label={t("Common.EndDate")}
                      value={end}
                      min={start || undefined}
                      onChange={(e) => setEnd(e.currentTarget.value)}
                    />
                  </Group>
                  <SegmentedControl
                    fullWidth
                    value={side}
                    onChange={setSide}
                    data={[
                      { value: "all", label: t("Stats.Both") },
                      { value: "white", label: t("Home.Personal.AsWhite") },
                      { value: "black", label: t("Home.Personal.AsBlack") },
                    ]}
                  />
                  <Switch
                    label={t("Tilt.Exclude")}
                    checked={exclude}
                    onChange={(e) => setExclude(e.currentTarget.checked)}
                  />
                  <button type="button" className={css.tiltLink} onClick={() => setTab("tilt")}>
                    {t("Tilt.Details", { n: flaggedCount })} →
                  </button>
                </Stack>
              </Popover.Dropdown>
            </Popover>
            <ActionIcon
              variant="default"
              size="input-sm"
              radius="sm"
              loading={refreshing}
              aria-label={t("Stats.Refresh")}
              title={t("Stats.Refresh")}
              onClick={onRefresh}
            >
              <IconRefresh size={18} />
            </ActionIcon>
            <Button
              variant="default"
              radius="sm"
              leftSection={<IconUsers size={17} />}
              onClick={onAccounts}
            >
              {t("Stats.Accounts")}
            </Button>
          </div>
        </div>
        <div className={css.top}>
          <SegmentedControl
            value={section.id}
            onChange={(id) => setTab(SECTIONS.find((g) => g.id === id)!.views[0])}
            data={SECTIONS.map((g) => ({ value: g.id, label: sectionLabels[g.id] }))}
          />
          <AnalysisCoverage />
        </div>
        {section.views.length > 1 && (
          <nav className={css.subnav} aria-label={sectionLabels[section.id]}>
            {section.views.map((view) => (
              <button
                key={view}
                type="button"
                aria-current={tab === view ? "page" : undefined}
                onClick={() => setTab(view)}
              >
                {viewLabels[view]}
              </button>
            ))}
          </nav>
        )}
        {error && <small>{t("Home.Databases.ErrorLoading", { error: String(error) })}</small>}
      </header>
      {tab === "tilt" && rows.length ? (
        !scores && !error ? (
          <small>{t("Common.Loading")}</small>
        ) : (
          <StatsTilt rows={rows} />
        )
      ) : !games.length ? (
        <Paper withBorder className={css.card}>
          {t("Common.NoResults")}
        </Paper>
      ) : (
        <Stack gap="md" key={tab}>
          {tab === "dna" && <StatsDNA games={games} scores={scores} />}
          {tab === "overview" && (
            <StatsOverview
              games={games}
              pools={ratingPools}
              scores={scores}
              context={context}
              onWeaknesses={() => setTab("weak")}
            />
          )}
          {tab === "ratings" && (
            <>
              <Ratings games={selected.games} source={poolLabel(selected.games[0])} />
              {ratingPanel}
              <StatsAccuracy data={scores} games={games} side={side} />
              <div className={css.pair}>
                {pools.map((p) => (
                  <Stack key={p.name} gap={4}>
                    <small>{poolLabel(p.games[0])}</small>
                    <Results games={p.games} />
                  </Stack>
                ))}
              </div>
            </>
          )}
          {tab === "openings" && (
            <>
              <Ranking games={games} detail onMore={() => setTab("overview")} />
              <OpeningsPanel
                key={file + side}
                playerName={name}
                openingSources={sources.filter((s) => file === "all" || s.file === file)}
                initialColor={side === "black" ? "black" : "white"}
              />
            </>
          )}
          {tab === "weak" &&
            (scores ? (
              <StatsWeaknesses
                games={games}
                previous={previous}
                scores={scores}
                context={context}
              />
            ) : (
              !error && <small>{t("Common.Loading")}</small>
            ))}
          {tab === "time" &&
            (scores ? (
              <StatsTime games={games} scores={scores} speedLabel={speedLabel} />
            ) : (
              !error && <small>{t("Common.Loading")}</small>
            ))}
          {tab === "activity" && (
            <>
              <Activity games={games} />
              <TimeControls games={games} />
            </>
          )}
        </Stack>
      )}
    </div>
  );
}
