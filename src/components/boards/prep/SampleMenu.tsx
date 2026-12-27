import {
  ActionIcon,
  Popover,
  SegmentedControl,
  Select,
  Slider,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { IconAdjustmentsHorizontal } from "@tabler/icons-react";
import { useAtom } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { trainingGradesAtom, trainingSpoilersAtom } from "@/state/training";
import {
  SAMPLE_SIZES,
  type SampleMix,
  type SampleSettings,
  type SampleSize,
} from "@/utils/accounts/sample";

/** Which games make the profile, and the less used aids. */
export function SampleMenu({
  sample,
  onChange,
}: {
  sample: SampleSettings;
  onChange: (next: SampleSettings) => void;
}) {
  const { t } = useTranslation();
  const [grades, setGrades] = useAtom(trainingGradesAtom);
  const [spoilers, setSpoilers] = useAtom(trainingSpoilersAtom);
  // The slider only asks for games once it is let go.
  const [share, setShare] = useState(sample.rapidShare);
  const year = new Date().getFullYear();
  return (
    <Popover position="bottom-end" width={330} shadow="md" trapFocus>
      <Popover.Target>
        <Tooltip label={t("Prep.Settings")} openDelay={400}>
          <ActionIcon variant="subtle" color="gray" size={30} aria-label={t("Prep.Settings")}>
            <IconAdjustmentsHorizontal size={19} />
          </ActionIcon>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="md">
          <Select
            label={t("Prep.Settings.Games")}
            allowDeselect={false}
            comboboxProps={{ withinPortal: false }}
            value={String(sample.size)}
            data={SAMPLE_SIZES.map((size) => ({
              value: String(size),
              label: size === "year" ? t("Profile.Year", { year }) : t("Profile.Last", { n: size }),
            }))}
            onChange={(v) => {
              const size: SampleSize | undefined = SAMPLE_SIZES.find((s) => String(s) === v);
              if (size) onChange({ ...sample, size });
            }}
          />
          <div>
            <Text size="sm" fw={500} mb={4}>
              {t("Profile.Speed")}
            </Text>
            <SegmentedControl
              fullWidth
              size="xs"
              value={sample.mix}
              onChange={(mix) => onChange({ ...sample, mix: mix as SampleMix })}
              data={[
                { value: "mix", label: t("Prep.Settings.Mix") },
                { value: "rapid", label: t("Databases.Speed.rapid") },
                { value: "blitz", label: t("Databases.Speed.blitz") },
              ]}
            />
            {sample.mix === "mix" && sample.size !== "year" && (
              <>
                <Slider
                  mt="sm"
                  min={0}
                  max={100}
                  step={10}
                  value={share}
                  label={null}
                  thumbLabel={t("Prep.Settings.Share")}
                  onChange={setShare}
                  onChangeEnd={(rapidShare) => onChange({ ...sample, rapidShare })}
                />
                <Text size="xs" c="dimmed" mt={6}>
                  {t("Prep.Settings.Split", { rapid: share, blitz: 100 - share })}
                </Text>
              </>
            )}
          </div>
          <TextInput
            label={t("Profile.Until")}
            type="date"
            value={sample.until}
            onChange={(e) => onChange({ ...sample, until: e.currentTarget.value })}
          />
          <Switch
            checked={grades}
            onChange={(e) => setGrades(e.currentTarget.checked)}
            label={t("Prep.Settings.Grades")}
          />
          <Switch
            checked={spoilers}
            onChange={(e) => setSpoilers(e.currentTarget.checked)}
            label={t("Prep.Settings.Spoilers")}
          />
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
