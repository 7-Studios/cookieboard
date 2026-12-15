import { SegmentedControl } from "@mantine/core";
import { useAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { useTranslation } from "react-i18next";

export type TrainMode = "mates" | "openings";

export const trainModeFamily = atomFamily((tab: string) =>
  atomWithStorage<TrainMode>(`train-mode-${tab}`, "mates"),
);

/** Mates / Openings switch at the top of the Train panel. */
export function TrainModeSwitch({ id }: { id: string }) {
  const { t } = useTranslation();
  const [mode, setMode] = useAtom(trainModeFamily(id));
  return (
    <SegmentedControl
      fullWidth
      radius="xl"
      value={mode}
      onChange={(v) => setMode(v as TrainMode)}
      data={[
        { value: "mates", label: t("Train.Mode.Mates") },
        { value: "openings", label: t("Train.Mode.Openings") },
      ]}
    />
  );
}
