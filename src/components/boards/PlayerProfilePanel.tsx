import {
  ActionIcon,
  Alert,
  Badge,
  Group,
  Loader,
  Progress,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { PlayerProfile } from "@/bindings";
import type { GameInputColor } from "@/state/atoms";
import type { ProfileSetup } from "@/utils/accounts/usePlayerProfile";
import type { LocalEngine } from "@/utils/engines";
import { OpponentSearch, OpeningScout } from "./OpponentPrep";
import css from "./PlayerProfilePanel.module.css";

function rate(n: number, total: number) {
  return total ? Math.round((100 * n) / total) + "%" : "—";
}

function ProfileSummary({
  profile,
  setup,
  color,
}: {
  profile: PlayerProfile;
  setup: ProfileSetup;
  color: GameInputColor;
}) {
  const { t, i18n } = useTranslation();
  const phases = [
    t("Board.Analysis.Opening"),
    t("Board.Analysis.Middlegame"),
    t("Board.Analysis.Endgame"),
  ];
  const moves = profile.phases.reduce((sum, p) => sum + p.moves, 0);
  const sideGames =
    color === "random"
      ? Math.min(profile.whiteGames, profile.blackGames)
      : color === "white"
        ? profile.blackGames
        : profile.whiteGames;
  const date = (value?: string) =>
    value
      ? new Date(value.replaceAll(".", "-") + "T12:00:00").toLocaleDateString(i18n.language)
      : "";
  return (
    <div className={css.card}>
      <Group justify="space-between" gap="xs">
        <Text fw={600}>{t("Profile.Analysis")}</Text>
        <Badge variant="light" color={sideGames < 10 ? "yellow" : "caramel"}>
          {sideGames < 10 ? t("Profile.Limited") : t("Profile.Ready")}
        </Badge>
      </Group>
      <Text size="xs" c="dimmed">
        {date(setup.first)} – {date(setup.last)}
      </Text>
      <div className={css.metrics}>
        {[
          [t("Common.Games"), setup.total],
          [t("Databases.Columns.Moves"), moves],
          [t("Home.Personal.Rating"), profile.rating || "—"],
          [t("Profile.Reports"), profile.reports],
        ].map(([label, value]) => (
          <div key={label}>
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <Group justify="space-between" gap="xs">
        <Text size="sm">
          {t("Profile.Colors", { white: profile.whiteGames, black: profile.blackGames })}
        </Text>
        <Text size="xs" c="dimmed">
          {t("Profile.Positions", { n: Object.keys(profile.book).length })}
        </Text>
      </Group>
      {sideGames < 10 && (
        <Text size="sm" c="yellow">
          {t("Profile.Sparse")}
        </Text>
      )}
      {profile.reports === 0 && (
        <Text size="sm" c="dimmed">
          {setup.preparing ? t("Scout.NoReports") : t("Profile.NoReports")}
        </Text>
      )}
      <div className={css.test}>
        <Text fw={600} size="sm">
          {t("Profile.Match")}
        </Text>
        {profile.tested > 0 ? (
          <>
            <Group justify="space-between" gap="xs">
              <Text size="sm">
                {t("Profile.Coverage", { n: profile.known, total: profile.tested })}
              </Text>
              <b>{rate(profile.known, profile.tested)}</b>
            </Group>
            <Progress size="sm" value={(100 * profile.known) / profile.tested} />
            {profile.known > 0 && (
              <>
                <Group justify="space-between" gap="xs">
                  <Text size="sm">
                    {t("Profile.Hits", { n: profile.hits, total: profile.known })}
                  </Text>
                  <b>{rate(profile.hits, profile.known)}</b>
                </Group>
                <Progress size="sm" color="teal" value={(100 * profile.hits) / profile.known} />
              </>
            )}
            <Text size="xs" c="dimmed">
              {t("Profile.Backtest", { n: profile.testGames })}
            </Text>
          </>
        ) : (
          <Text size="sm" c="dimmed">
            {t("Profile.MoreGames")}
          </Text>
        )}
      </div>
      <details>
        <summary>{t("Profile.Details")}</summary>
        <Stack gap="sm" mt="sm">
          {setup.openings.map(
            (o, i) =>
              o && (
                <div key={i}>
                  <Text size="xs" c="dimmed">
                    {i === 0 ? t("Profile.WhiteOpening") : t("Profile.BlackOpening")}
                  </Text>
                  <Text size="sm" fw={500}>
                    {o.name} · {o.total}
                  </Text>
                </div>
              ),
          )}
          <div className={css.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>{t("Profile.Phase")}</th>
                  <th>{t("Databases.Columns.Moves")}</th>
                  <th>{t("Profile.Captures")}</th>
                  <th>{t("Profile.Checks")}</th>
                  <th>{t("Profile.Errors")}</th>
                  <th>{t("Profile.Pace")}</th>
                </tr>
              </thead>
              <tbody>
                {profile.phases.map((p, i) => (
                  <tr key={phases[i]}>
                    <th>{phases[i]}</th>
                    <td>{p.moves}</td>
                    <td>{rate(p.captures, p.moves)}</td>
                    <td>{rate(p.checks, p.moves)}</td>
                    <td>{rate(p.mistakes, p.evaluated)}</td>
                    <td>
                      {p.medianSeconds == null
                        ? "—"
                        : p.medianSeconds.toLocaleString(i18n.language, {
                            maximumFractionDigits: 1,
                          }) + " s"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Text size="xs" c="dimmed">
            {t("Profile.TableNote")}
          </Text>
          {profile.pressureMoves > 0 && (
            <Text size="sm">
              {t("Profile.Pressure", { errors: profile.pressureErrors, n: profile.pressureMoves })}
            </Text>
          )}
          {profile.afterErrorMoves > 0 && (
            <Text size="sm">
              {t("Profile.Streak", {
                errors: profile.afterErrorErrors,
                n: profile.afterErrorMoves,
              })}
            </Text>
          )}
          <Text size="sm" c="dimmed">
            {t("Profile.How")}
          </Text>
        </Stack>
      </details>
    </div>
  );
}

export function PlayerProfilePanel({
  setup,
  color,
  stockfish,
}: {
  setup: ProfileSetup;
  color: GameInputColor;
  stockfish: LocalEngine | null;
}) {
  const { t } = useTranslation();
  const speeds: Record<string, string> = {
    bullet: t("Databases.Speed.bullet"),
    blitz: t("Databases.Speed.blitz"),
    rapid: t("Databases.Speed.rapid"),
    daily: t("Databases.Speed.daily"),
    classical: t("Databases.Speed.classical"),
    ultra_bullet: t("Profile.Ultra"),
    correspondence: t("Profile.Correspondence"),
    unknown: t("Profile.Unknown"),
  };
  return (
    <Stack gap="sm">
      {!stockfish && (
        <Alert color="yellow">
          {t("Profile.NeedEngine")} <Link to="/engines">{t("Train.NoEngine.Link")}</Link>
        </Alert>
      )}
      {setup.preparing ? (
        <OpponentSearch setup={setup} />
      ) : (
        <Text size="sm" c="dimmed">
          {t("Profile.Intro")}
        </Text>
      )}
      {setup.source && (
        <>
          {!setup.preparing && (
            <Group align="end" gap="xs" wrap="nowrap">
              <Select
                style={{ flex: 1, minWidth: 0 }}
                label={t("Profile.Player")}
                allowDeselect={false}
                value={setup.source.file}
                data={setup.sources.map((s) => ({
                  value: s.file,
                  label: s.player + " · " + s.site,
                }))}
                onChange={(v) => v && setup.setFile(v)}
              />
              <Tooltip label={t("Profile.Refresh")}>
                <ActionIcon
                  size="lg"
                  variant="default"
                  aria-label={t("Profile.Refresh")}
                  loading={setup.updating}
                  onClick={() => void setup.refresh()}
                >
                  <IconRefresh size={17} />
                </ActionIcon>
              </Tooltip>
            </Group>
          )}
          <div className={css.filters}>
            <Select
              label={t("Profile.Speed")}
              value={setup.speed}
              allowDeselect={false}
              onChange={(v) => v && setup.setSpeed(v)}
              data={[
                { value: "all", label: t("Profile.All") },
                ...setup.speeds.map((value) => ({ value, label: speeds[value] })),
              ]}
            />
            <Select
              label={t("Profile.Sample")}
              value={String(setup.limit)}
              allowDeselect={false}
              onChange={(v) => v && setup.setLimit(v === "year" ? v : Number(v))}
              data={[
                {
                  value: "year",
                  label: setup.preparing
                    ? t("Scout.Year", { year: setup.year })
                    : t("Profile.Year", { year: setup.year }),
                },
                ...["50", "100", "200", "500"].map((value) => ({
                  value,
                  label: t("Profile.Last", { n: value }),
                })),
              ]}
            />
            <TextInput
              label={t("Profile.Until")}
              type="date"
              min={setup.limit === "year" ? setup.year + "-01-01" : undefined}
              value={setup.until}
              onChange={(e) => setup.setUntil(e.currentTarget.value)}
            />
          </div>
        </>
      )}
      {setup.error ? (
        <Alert color="red">{t("Profile.LoadError")}</Alert>
      ) : setup.loading ? (
        <Group gap="xs" role="status">
          <Loader size="sm" />
          <Text size="sm">{setup.searching ? t("Scout.Searching") : t("Profile.Loading")}</Text>
        </Group>
      ) : !setup.source && setup.preparing ? null : !setup.source ? (
        <Alert>
          {t("Profile.Empty")}{" "}
          <Link to="/accounts" search={{ view: "manage" }}>
            {t("SideBar.Accounts")}
          </Link>
        </Alert>
      ) : !setup.profile || !setup.total ? (
        <Alert>{t("Profile.NoGames")}</Alert>
      ) : (
        <>
          {setup.preparing && (
            <OpeningScout
              key={JSON.stringify([
                setup.source.file,
                setup.speed,
                setup.limit,
                setup.until,
                color,
              ])}
              setup={setup}
              color={color}
            />
          )}
          <ProfileSummary setup={setup} profile={setup.profile} color={color} />
        </>
      )}
    </Stack>
  );
}
