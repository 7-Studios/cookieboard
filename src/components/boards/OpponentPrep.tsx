import { Alert, Button, Group, SegmentedControl, Stack, Text, TextInput } from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { repertoire, trainingLine } from "@/utils/accounts/opponent";
import type { ProfileSetup } from "@/utils/accounts/usePlayerProfile";
import type { GameInputColor } from "@/state/atoms";
import css from "./PlayerProfilePanel.module.css";

export function OpponentSearch({ setup: s }: { setup: ProfileSetup }) {
  const { t } = useTranslation();
  const errors = {
    invalid: t("Scout.Invalid"),
    network: t("Scout.Network"),
    rate: t("Scout.Rate"),
    missing: t("Scout.Missing"),
    empty: t("Scout.Empty"),
  };
  return (
    <Stack gap="xs">
      <Text size="sm" c="dimmed">
        {t("Scout.Intro")}
      </Text>
      <SegmentedControl
        fullWidth
        value={s.site}
        data={["Chess.com", "Lichess"]}
        onChange={(v) => s.setSite(v === "Lichess" ? v : "Chess.com")}
      />
      <Group wrap="nowrap" gap="xs" align="end">
        <TextInput
          style={{ flex: 1, minWidth: 0 }}
          label={t("Scout.Username")}
          value={s.name}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => s.setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              if (!s.searching && s.name.trim()) void s.search();
            }
          }}
        />
        <Button
          loading={s.searching}
          disabled={!s.name.trim()}
          onClick={() => void s.search()}
          leftSection={<IconSearch size={15} />}
        >
          {t("Scout.Find")}
        </Button>
      </Group>
      {s.failure && <Alert color="red">{errors[s.failure]}</Alert>}
      {s.opponent && (
        <Text size="xs" c="dimmed">
          {t("Scout.Loaded", {
            n: s.opponent.games.length,
            player: s.opponent.player,
            site: s.site,
          })}
        </Text>
      )}
    </Stack>
  );
}

export function OpeningScout({ setup: s, color }: { setup: ProfileSetup; color: GameInputColor }) {
  const { t } = useTranslation();
  const [side, pick] = useState("white");
  const [prefix, set] = useState<string[]>([]);
  const white = color === "random" ? side === "white" : color === "black";
  if (!s.opponent) return null;
  const { choices, total } = repertoire(s.selected, s.opponent, white, prefix);
  const line = trainingLine(prefix, white);
  const theirMove = white === (prefix.length % 2 === 0);
  return (
    <div className={css.card}>
      <Text fw={600}>{t("Scout.Repertoire")}</Text>
      {color === "random" ? (
        <SegmentedControl
          value={side}
          onChange={(v) => {
            pick(v);
            set([]);
          }}
          data={[
            { value: "white", label: t("Scout.White") },
            { value: "black", label: t("Scout.Black") },
          ]}
        />
      ) : (
        <Text size="sm" c="dimmed">
          {white ? t("Scout.White") : t("Scout.Black")}
        </Text>
      )}
      <Text size="xs" c="dimmed">
        {t("Scout.Explore")}
      </Text>
      {prefix.length > 0 && (
        <Group justify="space-between" gap="xs">
          <Text size="sm" fw={600}>
            {prefix.map((m, i) => (i % 2 === 0 ? 1 + i / 2 + ". " : "") + m).join(" ")}
          </Text>
          <Button size="compact-xs" variant="subtle" onClick={() => set(prefix.slice(0, -1))}>
            {t("Common.Back")}
          </Button>
        </Group>
      )}
      {total > 0 ? (
        <>
          <Text size="sm">{theirMove ? t("Scout.TheirTurn") : t("Scout.YourTurn")}</Text>
          {choices.slice(0, 4).map((c) => (
            <button
              className={css.line}
              key={c.san}
              onClick={() => set([...prefix, c.san])}
              type="button"
            >
              <b>{c.san}</b>
              <span className={css.meter}>
                <span style={{ width: (100 * c.count) / total + "%" }} />
              </span>
              <span>
                {c.count}/{total}
              </span>
              <span>{t("Scout.Score", { rate: Math.round((100 * c.points) / c.count) })}</span>
            </button>
          ))}
        </>
      ) : (
        <Text size="sm" c="dimmed">
          {prefix.length ? t("Scout.End") : t("Scout.NoSide")}
        </Text>
      )}
      {line && s.trainLine && (
        <Button variant="light" onClick={() => s.trainLine?.(line)}>
          {t("Scout.Practice")}
        </Button>
      )}
    </div>
  );
}
