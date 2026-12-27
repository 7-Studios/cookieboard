import {
  Alert,
  Checkbox,
  Collapse,
  Group,
  InputWrapper,
  NumberInput,
  Stack,
  SegmentedControl,
  Switch,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconArrowsShuffle, IconChevronDown, IconChevronUp } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { open } from "@tauri-apps/plugin-dialog";
import { useAtom, useAtomValue } from "jotai";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import FileInput from "@/components/common/FileInput";
import PieceComponent from "@/components/common/Piece";
import {
  enginesAtom,
  gameBotEngineAtom,
  gameBotLevelAtom,
  type GameInputColor,
  gameInputColorAtom,
  gameManualAtom,
  gameOpeningBookEnabledAtom,
  gameOpeningBookMaxPlyAtom,
  gameOpeningBookPathAtom,
  gamePlayer1SettingsAtom,
  gamePlayer2SettingsAtom,
  gameSameTimeControlAtom,
  gameTimeChoiceAtom,
  gameCustomTimeAtom,
} from "@/state/atoms";
import { BOT_LEVELS, botEngine, type BotLevel, TIME_PRESETS } from "@/utils/botLevels";
import type { LocalEngine } from "@/utils/engines";
import { EnginesSelect } from "./EnginesSelect";
import { OpponentForm } from "./OpponentForm";
import { PlayerProfilePanel } from "./PlayerProfilePanel";
import type { ProfileSetup } from "@/utils/accounts/usePlayerProfile";
import classes from "./PlaySetup.module.css";

function Option({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <UnstyledButton
      className={classes.option}
      data-active={active || undefined}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </UnstyledButton>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack gap={8} role="group" aria-label={label}>
      <span className={classes.label}>{label}</span>
      {children}
    </Stack>
  );
}

/** What the player picks before a game: level, time and color, the rest under Advanced. */
export function PlaySetup({
  onColor,
  profileMode,
  onProfile,
  setup,
  stockfish,
}: {
  onColor: (color: GameInputColor) => void;
  profileMode: boolean;
  onProfile: (enabled: boolean) => void;
  setup: ProfileSetup;
  stockfish: LocalEngine | null;
}) {
  const { t } = useTranslation();
  const engines = (useAtomValue(enginesAtom) ?? []).filter(
    (e): e is LocalEngine => e.type === "local",
  );
  const [level, setLevel] = useAtom(gameBotLevelAtom);
  const [engineId, setEngineId] = useAtom(gameBotEngineAtom);
  const [time, setTime] = useAtom(gameTimeChoiceAtom);
  const [custom, setCustom] = useAtom(gameCustomTimeAtom);
  const [color, setColor] = useAtom(gameInputColorAtom);
  const [manual, setManual] = useAtom(gameManualAtom);
  const [advanced, setAdvanced] = useState(manual);
  const engine = botEngine(engines, engineId);

  const levelNames: Record<string, string> = {
    400: t("Play.Level.Beginner"),
    600: t("Play.Level.Beginner"),
    800: t("Play.Level.Casual"),
    1000: t("Play.Level.Casual"),
    1200: t("Play.Level.Club"),
    1500: t("Play.Level.Club"),
    1800: t("Play.Level.Strong"),
  };
  const levelName = (value: BotLevel) =>
    value === "max" ? (engine?.name ?? "Stockfish") : levelNames[value];

  const pickColor = (value: GameInputColor) => {
    setColor(value);
    onColor(value);
  };

  return (
    <Stack gap="lg">
      <Stack gap="sm">
        <h2 className={classes.title}>
          {profileMode
            ? setup.preparing
              ? t("Scout.Title")
              : t("Profile.Title")
            : t(manual ? "Play.TitleManual" : "Play.Title")}
        </h2>
        <SegmentedControl
          fullWidth
          className={classes.mode}
          value={profileMode ? (setup.preparing ? "scout" : "profile") : "normal"}
          onChange={(value) => {
            onProfile(value !== "normal");
            setup.prepare(value === "scout");
            if (value !== "normal") setManual(false);
          }}
          data={[
            { value: "normal", label: t("Play.NewGame") },
            { value: "profile", label: t("Profile.Mode") },
            { value: "scout", label: t("Scout.Tab") },
          ]}
        />
      </Stack>
      {profileMode && <PlayerProfilePanel setup={setup} color={color} stockfish={stockfish} />}

      {!manual && !profileMode && engines.length === 0 && (
        <Alert color="yellow" title={t("Train.NoEngine.Title")}>
          <Text size="sm">
            {t("Play.NoEngine")} <Link to="/engines">{t("Train.NoEngine.Link")}</Link>
          </Text>
        </Alert>
      )}

      {!manual && (
        <>
          {!profileMode && (
            <Section label={t("Play.Level")}>
              <div className={classes.grid}>
                {BOT_LEVELS.map((value) => (
                  <Option key={value} active={level === value} onClick={() => setLevel(value)}>
                    <span className={classes.big}>{value === "max" ? t("Play.Max") : value}</span>
                    <span className={classes.small}>{levelName(value)}</span>
                  </Option>
                ))}
              </div>
              <Text size="sm" c="dimmed">
                {t("Play.LevelHint")}
              </Text>
            </Section>
          )}

          <Section label={t("Play.Time")}>
            <div className={classes.grid}>
              {TIME_PRESETS.map(({ id }) => (
                <Option key={id} active={time === id} onClick={() => setTime(id)}>
                  {id}
                </Option>
              ))}
              <Option active={time === "none"} onClick={() => setTime("none")}>
                {t("Play.NoClock")}
              </Option>
              <Option active={time === "custom"} onClick={() => setTime("custom")}>
                {t("Play.Custom")}
              </Option>
            </div>
            {time === "custom" && (
              <Group grow>
                <NumberInput
                  label={t("Play.Minutes")}
                  min={0.5}
                  max={600}
                  step={1}
                  value={custom.seconds / 60_000}
                  onChange={(v) =>
                    typeof v === "number" &&
                    v > 0 &&
                    setCustom((prev) => ({ ...prev, seconds: Math.round(v * 60_000) }))
                  }
                />
                <NumberInput
                  label={t("Play.Increment")}
                  min={0}
                  max={600}
                  value={custom.increment / 1000}
                  onChange={(v) =>
                    typeof v === "number" &&
                    v >= 0 &&
                    setCustom((prev) => ({ ...prev, increment: Math.round(v * 1000) }))
                  }
                />
              </Group>
            )}
          </Section>
        </>
      )}

      <Section label={t(manual ? "Play.FirstColor" : "Play.Color")}>
        <div className={classes.colors}>
          <Option active={color === "white"} onClick={() => pickColor("white")}>
            <PieceComponent piece={{ role: "king", color: "white" }} size={40} />
            {t("Fen.White")}
          </Option>
          <Option active={color === "random"} onClick={() => pickColor("random")}>
            <Group h={40}>
              <IconArrowsShuffle size={24} color="var(--cb-text-secondary)" />
            </Group>
            {t("Play.Random")}
          </Option>
          <Option active={color === "black"} onClick={() => pickColor("black")}>
            <span className={classes.darkPiece}>
              <PieceComponent piece={{ role: "king", color: "black" }} size={34} />
            </span>
            {t("Fen.Black")}
          </Option>
        </div>
      </Section>

      {!profileMode && (
        <div className={classes.advanced}>
          <UnstyledButton
            className={classes.advancedToggle}
            aria-expanded={advanced}
            onClick={() => setAdvanced((v) => !v)}
          >
            <div>
              <Text fw={600}>{t("Play.Advanced")}</Text>
              <Text size="sm" c="dimmed">
                {t("Play.AdvancedDesc")}
              </Text>
            </div>
            {advanced ? <IconChevronUp size={18} /> : <IconChevronDown size={18} />}
          </UnstyledButton>
          <Collapse expanded={advanced}>
            <div className={classes.advancedBody}>
              <Switch
                checked={manual}
                onChange={(e) => setManual(e.currentTarget.checked)}
                label={t("Play.Manual")}
                description={t("Play.ManualDesc")}
              />
              {manual ? (
                <ManualSides />
              ) : (
                engines.length > 0 && (
                  <InputWrapper label={t("Common.Engine")} description={t("Play.EngineDesc")}>
                    <EnginesSelect engine={engine} setEngine={(e) => setEngineId(e?.id ?? null)} />
                  </InputWrapper>
                )
              )}
              <OpeningBook />
            </div>
          </Collapse>
        </div>
      )}
    </Stack>
  );
}

/** Both sides by hand: people or engines, each with its own clock and engine options. */
function ManualSides() {
  const { t } = useTranslation();
  const [player1, setPlayer1] = useAtom(gamePlayer1SettingsAtom);
  const [player2, setPlayer2] = useAtom(gamePlayer2SettingsAtom);
  const [sameTime, setSameTime] = useAtom(gameSameTimeControlAtom);
  return (
    <>
      <div className={classes.sides}>
        <Section label={t("Play.FirstPlayer")}>
          <OpponentForm
            sameTimeControl={sameTime}
            opponent={player1}
            setOpponent={setPlayer1}
            setOtherOpponent={setPlayer2}
          />
        </Section>
        <Section label={t("Play.SecondPlayer")}>
          <OpponentForm
            sameTimeControl={sameTime}
            opponent={player2}
            setOpponent={setPlayer2}
            setOtherOpponent={setPlayer1}
          />
        </Section>
      </div>
      <Checkbox
        label={t("Board.Opponent.SameTimeControl")}
        checked={sameTime}
        onChange={(e) => {
          const { checked } = e.currentTarget;
          setSameTime(checked);
          if (checked) {
            setPlayer2((prev) => ({
              ...prev,
              timeControl: player1.timeControl,
              timeUnit: player1.timeUnit,
              incrementUnit: player1.incrementUnit,
            }));
          }
        }}
      />
    </>
  );
}

function OpeningBook() {
  const { t } = useTranslation();
  const [path, setPath] = useAtom(gameOpeningBookPathAtom);
  const [enabled, setEnabled] = useAtom(gameOpeningBookEnabledAtom);
  const [maxPly, setMaxPly] = useAtom(gameOpeningBookMaxPlyAtom);

  async function select() {
    const selected = await open({
      multiple: false,
      filters: [{ name: t("Play.OpeningBook"), extensions: ["pgn", "epd", "bin", "zip"] }],
    });
    if (typeof selected === "string") setPath(selected);
  }

  return (
    <Stack gap="sm">
      <Checkbox
        label={t("Board.Opponent.EnableOpeningBook")}
        checked={enabled}
        onChange={(e) => setEnabled(e.currentTarget.checked)}
      />
      {enabled && (
        <>
          <FileInput
            label={`${t("Play.OpeningBook")} (.pgn/.epd/.bin/.zip)`}
            description={t("Import.PGN.ClickToSelect")}
            filename={path}
            onClick={select}
          />
          {path?.includes(".bin") && (
            <NumberInput
              label={t("Play.BookMaxPly")}
              description={t("Play.BookMaxPly.Desc")}
              min={1}
              value={maxPly}
              onChange={(value) => {
                if (typeof value === "number" && Number.isFinite(value)) {
                  setMaxPly(Math.max(1, Math.trunc(value)));
                }
              }}
            />
          )}
        </>
      )}
    </Stack>
  );
}
