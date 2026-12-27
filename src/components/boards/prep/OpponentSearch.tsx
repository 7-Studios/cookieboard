import {
  Alert,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { ProfileSetup } from "@/utils/accounts/usePlayerProfile";
import css from "./prep.module.css";
import { SampleMenu } from "./SampleMenu";

/** How far the search for games has gone. */
export function SearchProgress({ setup: s }: { setup: ProfileSetup }) {
  const { t, i18n } = useTranslation();
  const { progress } = s;
  if (!progress) return null;
  return (
    <Group gap="sm" role="status" wrap="nowrap">
      <Loader size="sm" />
      <div style={{ flex: 1 }}>
        <Text size="sm" fw={500}>
          {t("Prep.Sample.Speeds", { rapid: progress.rapid, blitz: progress.blitz })}
        </Text>
        <Text size="sm" c="dimmed">
          {progress.back
            ? t("Prep.Search.Back", {
                month: new Date(
                  progress.back.replaceAll(".", "-") + "T12:00:00",
                ).toLocaleDateString(i18n.language, { month: "long", year: "numeric" }),
              })
            : t("Scout.Searching")}
        </Text>
      </div>
      <Button size="compact-sm" variant="subtle" color="gray" onClick={s.cancel}>
        {t("Common.Cancel")}
      </Button>
    </Group>
  );
}

export function SearchFailure({ setup: s }: { setup: ProfileSetup }) {
  const { t } = useTranslation();
  if (!s.failure) return null;
  const text = {
    invalid: t("Scout.Invalid"),
    network: t("Scout.Network"),
    rate: t("Scout.Rate"),
    missing: t("Scout.Missing"),
    empty: t("Prep.Search.Empty"),
  }[s.failure];
  return (
    <Alert color="red">
      {text}
      {(s.failure === "network" || s.failure === "rate") && (
        <Button mt="xs" size="compact-sm" variant="default" onClick={() => void s.search()}>
          {t("Prep.Search.Retry")}
        </Button>
      )}
    </Alert>
  );
}

export function OpponentSearch({ setup: s }: { setup: ProfileSetup }) {
  const { t } = useTranslation();
  const { sample } = s;
  const games =
    sample.size === "year"
      ? t("Profile.Year", { year: new Date().getFullYear() })
      : t("Profile.Last", { n: sample.size });
  const split =
    sample.mix === "mix"
      ? sample.size === "year"
        ? t("Prep.Settings.Mix")
        : t("Prep.Settings.Split", { rapid: sample.rapidShare, blitz: 100 - sample.rapidShare })
      : t(sample.mix === "rapid" ? "Databases.Speed.rapid" : "Databases.Speed.blitz");
  return (
    <Stack gap="md" pt="sm">
      <h2 className={css.heading} style={{ fontSize: "1.35rem" }}>
        {t("Prep.Search.Title")}
      </h2>
      <SegmentedControl
        fullWidth
        className={css.segment}
        value={s.site}
        data={["Chess.com", "Lichess"]}
        onChange={(v) => s.setSite(v === "Lichess" ? v : "Chess.com")}
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!s.searching && s.name.trim()) void s.search();
        }}
      >
        <Group wrap="nowrap" gap="xs">
          <TextInput
            style={{ flex: 1, minWidth: 0 }}
            size="md"
            aria-label={t("Scout.Username")}
            placeholder={t("Scout.Username")}
            value={s.name}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => s.setName(e.currentTarget.value)}
          />
          <Button
            type="submit"
            size="md"
            loading={s.searching}
            disabled={!s.name.trim()}
            leftSection={<IconSearch size={17} />}
          >
            {t("Scout.Find")}
          </Button>
        </Group>
      </form>
      {s.searching ? (
        <SearchProgress setup={s} />
      ) : (
        <Group justify="space-between" wrap="nowrap" gap="xs">
          <span className={css.quiet}>
            {games} · {split}
          </span>
          <SampleMenu sample={sample} onChange={s.setSample} />
        </Group>
      )}
      <SearchFailure setup={s} />
    </Stack>
  );
}
