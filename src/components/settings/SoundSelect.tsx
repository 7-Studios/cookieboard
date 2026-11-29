import {
  Button,
  Combobox,
  Group,
  Input,
  InputBase,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
  useCombobox,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconFolderOpen, IconPlayerPlay, IconRefresh } from "@tabler/icons-react";
import { useAtom } from "jotai";
import { useTranslation } from "react-i18next";
import useSWR, { mutate } from "swr";
import { soundCollectionAtom } from "@/state/atoms";
import {
  BUNDLED_SOUND_PACKS,
  coveredEvents,
  LEGACY_SOUND_COLLECTIONS,
  SOUND_EVENTS,
} from "@/utils/packs/sounds";
import { clearUserPackCache, openUserPackFolder } from "@/utils/packs/user";
import { getUserSoundPacks, playSoundEvent, reloadUserSoundPacks } from "@/utils/sound";

type Item = {
  label: string;
  value: string;
  files: string[];
};

const USER_SOUND_PACKS_KEY = "user-sound-packs";

export default function SoundSelect() {
  const { t } = useTranslation();
  const combobox = useCombobox({
    onDropdownClose: () => combobox.resetSelectedOption(),
  });

  const [soundCollection, setSoundCollection] = useAtom(soundCollectionAtom);
  const { data: userPacks } = useSWR(USER_SOUND_PACKS_KEY, () => getUserSoundPacks());

  const groups: { label: string; items: Item[] }[] = [
    {
      label: t("Settings.Sound.Packs.Bundled"),
      items: BUNDLED_SOUND_PACKS.map((p) => ({
        label: p.name,
        value: p.id,
        files: Object.keys(p.files),
      })),
    },
    {
      label: t("Settings.Sound.Packs.User"),
      items: (userPacks ?? []).map((p) => ({ label: p.name, value: p.id, files: p.files })),
    },
    {
      label: t("Settings.Sound.Packs.Classic"),
      items: Object.entries(LEGACY_SOUND_COLLECTIONS).map(([value, c]) => ({
        label: c.label,
        value,
        files: c.files,
      })),
    },
  ].filter((g) => g.items.length > 0);

  const selected = groups.flatMap((g) => g.items).find((p) => p.value === soundCollection);
  const covered = new Set(selected ? coveredEvents(selected.files) : []);

  const reload = () => {
    reloadUserSoundPacks();
    clearUserPackCache();
    mutate(USER_SOUND_PACKS_KEY);
  };

  return (
    <Stack gap="xs" align="flex-end">
      <Combobox
        store={combobox}
        withinPortal={true}
        onOptionSubmit={(val) => {
          setSoundCollection(val);
          playSoundEvent("move", { collection: val, force: true });
          combobox.closeDropdown();
        }}
      >
        <Combobox.Target>
          <InputBase
            component="button"
            type="button"
            pointer
            onClick={() => combobox.toggleDropdown()}
            multiline
            w="12rem"
          >
            {selected ? (
              <Text fz="sm" fw={500}>
                {selected.label}
              </Text>
            ) : (
              <Input.Placeholder>{t("Common.PickValue")}</Input.Placeholder>
            )}
          </InputBase>
        </Combobox.Target>

        <Combobox.Dropdown>
          <Combobox.Options>
            <ScrollArea.Autosize mah={260} type="always">
              {groups.map((g) => (
                <Combobox.Group label={g.label} key={g.label}>
                  {g.items.map((item) => (
                    <Combobox.Option value={item.value} key={item.value}>
                      <Text fz="sm" fw={500}>
                        {item.label}
                      </Text>
                    </Combobox.Option>
                  ))}
                </Combobox.Group>
              ))}
            </ScrollArea.Autosize>
          </Combobox.Options>
        </Combobox.Dropdown>
      </Combobox>

      <Group gap={6} justify="flex-end" maw="34rem">
        {SOUND_EVENTS.map((event) => (
          <Tooltip
            key={event}
            label={
              covered.has(event)
                ? t("Settings.Sound.Packs.Own")
                : t("Settings.Sound.Packs.Fallback")
            }
          >
            <Button
              size="compact-xs"
              variant={covered.has(event) ? "light" : "default"}
              leftSection={<IconPlayerPlay size="0.75rem" />}
              onClick={() => playSoundEvent(event, { force: true })}
            >
              {t(`Settings.Sound.Events.${event}`)}
            </Button>
          </Tooltip>
        ))}
      </Group>

      <Group gap="xs">
        <Button
          size="compact-sm"
          variant="default"
          leftSection={<IconFolderOpen size="0.9rem" />}
          onClick={() =>
            openUserPackFolder("sounds").catch((e) =>
              notifications.show({ title: t("Common.Error"), message: String(e), color: "red" }),
            )
          }
        >
          {t("Settings.Sound.Packs.OpenFolder")}
        </Button>
        <Button
          size="compact-sm"
          variant="default"
          leftSection={<IconRefresh size="0.9rem" />}
          onClick={reload}
        >
          {t("Settings.Sound.Packs.Reload")}
        </Button>
      </Group>
    </Stack>
  );
}
