import {
  Alert,
  Button,
  CloseButton,
  Group,
  Loader,
  Menu,
  NumberInput,
  SegmentedControl,
  Select,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconChessKing,
  IconChessKingFilled,
  IconChevronDown,
  IconClock,
  IconPlayerPlay,
  IconRefresh,
} from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useAtom } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { gameCustomTimeAtom, gameTimeChoiceAtom } from "@/state/atoms";
import { trainingModeAtom } from "@/state/training";
import { sampleReliability } from "@/utils/accounts/sample";
import type { ProfileSetup } from "@/utils/accounts/usePlayerProfile";
import { TIME_PRESETS, type TimeChoice } from "@/utils/botLevels";
import type { LocalEngine } from "@/utils/engines";
import { Explorer } from "./Explorer";
import { OpponentSearch, SearchFailure, SearchProgress } from "./OpponentSearch";
import { PersonHeader } from "./PersonHeader";
import css from "./prep.module.css";
import { ProfileView } from "./ProfileView";
import { SampleMenu } from "./SampleMenu";

function Clock() {
  const { t } = useTranslation();
  const [time, setTime] = useAtom(gameTimeChoiceAtom);
  const [custom, setCustom] = useAtom(gameCustomTimeAtom);
  return (
    <Group gap="xs" wrap="nowrap" align="end">
      <Select
        style={{ flex: 1.2 }}
        aria-label={t("Play.Time")}
        leftSection={<IconClock size={17} />}
        allowDeselect={false}
        value={time}
        onChange={(v) => v && setTime(v as TimeChoice)}
        data={[
          ...TIME_PRESETS.map(({ id }) => ({ value: id, label: id })),
          { value: "none", label: t("Play.NoClock") },
          { value: "custom", label: t("Play.Custom") },
        ]}
      />
      {time === "custom" && (
        <>
          <NumberInput
            style={{ flex: 1 }}
            aria-label={t("Play.Minutes")}
            suffix=" min"
            min={0.5}
            max={600}
            value={custom.seconds / 60_000}
            onChange={(v) =>
              typeof v === "number" &&
              v > 0 &&
              setCustom((prev) => ({ ...prev, seconds: Math.round(v * 60_000) }))
            }
          />
          <NumberInput
            style={{ flex: 1 }}
            aria-label={t("Play.Increment")}
            prefix="+"
            suffix=" s"
            min={0}
            max={600}
            value={custom.increment / 1000}
            onChange={(v) =>
              typeof v === "number" &&
              v >= 0 &&
              setCustom((prev) => ({ ...prev, increment: Math.round(v * 1000) }))
            }
          />
        </>
      )}
    </Group>
  );
}

/** Who the profile belongs to, which games it comes from and which color it plays. */
function Opponent({ setup: s }: { setup: ProfileSetup }) {
  const { t } = useTranslation();
  const { source, profile } = s;
  if (!source) return null;
  const games = profile ? (s.rivalWhite ? profile.whiteGames : profile.blackGames) : 0;
  const level = sampleReliability(games);
  const names = {
    high: t("Prep.Sample.Solid"),
    medium: t("Prep.Sample.Fair"),
    low: t("Prep.Sample.Small"),
  };
  const others = s.sources.filter((o) => o.file !== source.file);
  const wanted = s.sample.size === "year" ? 0 : s.sample.size;
  const short = s.preparing && s.selected.length < wanted;
  return (
    <>
      <PersonHeader
        player={source.player}
        site={source.site}
        name={
          !s.preparing && others.length > 0 ? (
            <Menu position="bottom-start">
              <Menu.Target>
                <UnstyledButton className={css.name} aria-label={t("Profile.Player")}>
                  {source.player}
                  <IconChevronDown size={16} />
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                {others.map((o) => (
                  <Menu.Item key={o.file} onClick={() => s.setFile(o.file)}>
                    {o.player} · {o.site}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          ) : undefined
        }
        details={
          profile?.rating
            ? t("Prep.Rating", { site: source.site, rating: profile.rating })
            : source.site
        }
      >
        {profile && (
          <Tooltip label={t("Prep.Sample.ReliabilityHint", { n: games })} multiline maw={280}>
            <div className={css.sample}>
              <div style={{ fontWeight: 600 }}>
                <span className={css.dot} data-level={level} />
                {names[level]}
              </div>
              <div className={css.quiet}>
                {t("Prep.Sample.Speeds", { rapid: s.counts.rapid, blitz: s.counts.blitz })}
              </div>
            </div>
          </Tooltip>
        )}
        <Group gap={0} wrap="nowrap">
          <SampleMenu sample={s.sample} onChange={s.setSample} />
          {s.preparing ? (
            <Tooltip label={t("Prep.Search.Another")} openDelay={400}>
              <CloseButton size={30} aria-label={t("Prep.Search.Another")} onClick={s.clear} />
            </Tooltip>
          ) : (
            <Tooltip label={t("Profile.Refresh")} openDelay={400}>
              <CloseButton
                size={30}
                icon={<IconRefresh size={18} />}
                aria-label={t("Profile.Refresh")}
                onClick={() => void s.refresh()}
              />
            </Tooltip>
          )}
        </Group>
      </PersonHeader>
      {short && !s.searching && (
        <Text size="sm" c="dimmed">
          {t(s.stop === "limit" ? "Prep.Sample.Limit" : "Prep.Sample.All", {
            n: s.selected.length,
          })}
        </Text>
      )}
      <SegmentedControl
        fullWidth
        className={css.segment}
        value={s.rivalWhite ? "white" : "black"}
        onChange={(v) => s.setRivalWhite(v === "white")}
        data={[
          {
            value: "white",
            label: (
              <>
                <IconChessKingFilled size={16} aria-hidden />
                {t("Scout.White")}
              </>
            ),
          },
          {
            value: "black",
            label: (
              <>
                <IconChessKing size={16} aria-hidden />
                {t("Scout.Black")}
              </>
            ),
          },
        ]}
      />
    </>
  );
}

/** Study a profile on the board and start a game against it from the position in view. */
export function PrepPanel({
  setup: s,
  engine,
  atStart,
  finished,
  starting,
  onPlay,
}: {
  setup: ProfileSetup;
  engine: LocalEngine | null;
  /** The board shows the starting position. */
  atStart: boolean;
  /** The position in view is the end of a game. */
  finished: boolean;
  starting: boolean;
  onPlay: () => void;
}) {
  const { t } = useTranslation();
  const [view, setView] = useState<"openings" | "profile">("openings");
  const [mode, setMode] = useAtom(trainingModeAtom);
  const [time] = useAtom(gameTimeChoiceAtom);
  const { profile, memory } = s;

  if (s.preparing && !s.opponent) return <OpponentSearch setup={s} />;
  if (!s.preparing && !s.source && !s.loading && !s.error)
    return (
      <Alert>
        {t("Profile.Empty")}{" "}
        <Link to="/accounts" search={{ view: "manage" }}>
          {t("SideBar.Accounts")}
        </Link>
      </Alert>
    );

  const modes = [
    { id: "assisted", name: t("Prep.Mode.Assisted"), text: t("Prep.Mode.AssistedDesc") },
    {
      id: "simulation",
      name: t("Prep.Mode.Simulation"),
      text: t(time === "none" ? "Prep.Mode.SimulationNoClock" : "Prep.Mode.SimulationDesc"),
    },
  ] as const;

  return (
    <>
      <Opponent setup={s} />
      <SearchProgress setup={s} />
      <SearchFailure setup={s} />
      {!engine && (
        <Alert color="yellow">
          {t("Profile.NeedEngine")} <Link to="/engines">{t("Train.NoEngine.Link")}</Link>
        </Alert>
      )}
      {s.error ? (
        <Alert color="red">{t("Profile.LoadError")}</Alert>
      ) : !profile || !memory ? (
        s.loading || s.updating ? (
          <Group gap="xs" role="status">
            <Loader size="sm" />
            <Text size="sm">{t("Prep.Building")}</Text>
          </Group>
        ) : (
          <Alert>{t("Profile.NoGames")}</Alert>
        )
      ) : (
        <>
          <div className={css.tabs} role="tablist">
            {(["openings", "profile"] as const).map((id) => (
              <UnstyledButton
                key={id}
                className={css.tab}
                role="tab"
                aria-selected={view === id}
                onClick={() => setView(id)}
              >
                {t(id === "openings" ? "Prep.Tab.Openings" : "Prep.Tab.Profile")}
              </UnstyledButton>
            ))}
          </div>
          <div className={css.scroll} role="tabpanel">
            {view === "openings" ? (
              <Explorer memory={memory} rivalWhite={s.rivalWhite} />
            ) : (
              <ProfileView setup={s} profile={profile} engine={engine} />
            )}
          </div>
          <div className={css.footer}>
            <div className={css.modes} role="radiogroup" aria-label={t("Prep.Mode")}>
              {modes.map(({ id, name, text }) => (
                <UnstyledButton
                  key={id}
                  className={css.mode}
                  role="radio"
                  aria-checked={mode === id}
                  onClick={() => setMode(id)}
                >
                  <b>{name}</b>
                  <span className={css.quiet}>{text}</span>
                </UnstyledButton>
              ))}
            </div>
            {mode === "simulation" && <Clock />}
            <Button
              size="lg"
              loading={starting}
              disabled={!engine || finished}
              leftSection={<IconPlayerPlay size={20} />}
              onClick={onPlay}
            >
              {t(
                finished
                  ? "Prep.Play.Finished"
                  : atStart
                    ? "Prep.Play.Start"
                    : "Prep.Play.Position",
              )}
            </Button>
          </div>
        </>
      )}
    </>
  );
}
