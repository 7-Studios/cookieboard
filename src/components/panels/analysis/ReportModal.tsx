import {
  Button,
  Checkbox,
  Collapse,
  Group,
  Modal,
  NumberInput,
  Select,
  Stack,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconChevronDown } from "@tabler/icons-react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { memo, useContext, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { analysisSettingsAtom, foregroundReportsAtom } from "@/utils/accounts/analysisSettings";
import { useStore } from "zustand";
import { commands, type GoMode } from "@/bindings";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { enginesAtom, referenceDbAtom } from "@/state/atoms";
import type { LocalEngine } from "@/utils/engines";
import { computeBookPlies } from "@/utils/reports/book";
import { buildReport, gameHash } from "@/utils/reports/format";
import { saveReport } from "@/utils/reports/storage";
import { playSoundEvent } from "@/utils/sound";

/** Time per position, in milliseconds. */
const DEFAULT_TIME = 3000;

const DEFAULT_SETTINGS = {
  novelty: false,
  reversed: true,
  variations: true,
  applyToTree: true,
  goMode: { t: "Time", c: DEFAULT_TIME } as Exclude<GoMode, { t: "Infinite" }>,
  engine: "",
};

/**
 * Before 2.0 every analysis stored its options, so the old defaults (novelties on,
 * 500 ms) sit in "report-settings" for everyone. Keep the rest of those choices.
 */
function initialSettings(): typeof DEFAULT_SETTINGS {
  try {
    const old = JSON.parse(localStorage.getItem("report-settings") ?? "{}");
    const oldTime = old.goMode?.t === "Time" && old.goMode.c === 500;
    return {
      ...DEFAULT_SETTINGS,
      ...old,
      novelty: DEFAULT_SETTINGS.novelty,
      goMode: old.goMode && !oldTime ? old.goMode : DEFAULT_SETTINGS.goMode,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const reportSettingsAtom = atomWithStorage("report-settings-2", initialSettings());

function ReportModal({
  tab,
  initialFen,
  moves,
  reportingMode,
  closeReportingMode,
  setInProgress,
}: {
  tab: string;
  initialFen: string;
  moves: string[];
  reportingMode: boolean;
  closeReportingMode: () => void;
  setInProgress: (value: boolean) => void;
}) {
  const { t } = useTranslation();

  const trackManual = useSetAtom(foregroundReportsAtom);
  const { compress } = useAtomValue(analysisSettingsAtom);
  const referenceDb = useAtomValue(referenceDbAtom);
  const engines = useAtomValue(enginesAtom);
  const localEngines = useMemo(
    () => (engines ?? []).filter((e): e is LocalEngine => e.type === "local"),
    [engines],
  );
  const store = useContext(TreeStateContext)!;
  const addAnalysis = useStore(store, (s) => s.addAnalysis);
  const setActiveReport = useStore(store, (s) => s.setActiveReport);
  const headers = useStore(store, (s) => s.headers);

  const [reportSettings, setReportSettings] = useAtom(reportSettingsAtom);

  const [advanced, setAdvanced] = useState(false);

  const form = useForm({
    initialValues: reportSettings,
    validate: {
      engine: (value) => {
        if (!value) return t("Board.Analysis.EngineRequired");
      },
      novelty: (value) => {
        if (value && !referenceDb) return t("Board.Analysis.RefDBRequired");
      },
    },
  });

  useEffect(() => {
    const engine =
      localEngines.length === 0
        ? ""
        : !reportSettings.engine || !localEngines.some((l) => l.id === reportSettings.engine)
          ? localEngines[0].id
          : reportSettings.engine;

    form.setValues({ ...reportSettings, applyToTree: reportSettings.applyToTree ?? true, engine });
  }, [localEngines, reportSettings]);

  function analyze() {
    setReportSettings(form.values);
    setInProgress(true);
    trackManual((n) => n + 1);
    closeReportingMode();
    const engine = localEngines.find((e) => e.id === form.values.engine);
    const engineSettings = (engine?.settings ?? []).map((s) => ({
      ...s,
      value: s.value?.toString() ?? "",
    }));

    const earlyStop = form.values.goMode.t === "Time";
    commands
      .analyzeGame(
        `report_${tab}`,
        engine?.path ?? "",
        form.values.goMode,
        {
          earlyStop,
          annotateNovelties: form.values.novelty,
          fen: initialFen,
          referenceDb,
          reversed: form.values.reversed,
          moves,
        },
        engineSettings,
      )
      .then(async (analysis) => {
        if (analysis.status !== "ok") return;
        // The report can take minutes: let the user know it is ready.
        playSoundEvent("notify", { exact: true, force: true });
        if (!engine) return;
        try {
          const report = buildReport({
            gameHash: await gameHash(initialFen, moves),
            initialFen,
            moves,
            analysis: analysis.data,
            engine: {
              id: engine.id,
              name: engine.name,
              version: engine.version || null,
              path: engine.path,
            },
            goMode: form.values.goMode,
            options: {
              reversed: form.values.reversed,
              annotateNovelties: form.values.novelty,
              multiPv: 2,
              adaptive: earlyStop,
              showVariations: form.values.applyToTree && form.values.variations,
            },
            bookPlies: await computeBookPlies(initialFen, moves, analysis.data),
            players: { white: headers.white || null, black: headers.black || null },
          });
          if (form.values.applyToTree) {
            addAnalysis(analysis.data, {
              showVariations: form.values.variations,
              classified: report.classified,
            });
          }
          setActiveReport(report);
          await saveReport(report, compress);
        } catch (e) {
          notifications.show({
            title: t("Report.SaveFailed"),
            message: e instanceof Error ? e.message : String(e),
            color: "red",
          });
        }
      })
      .finally(() => {
        trackManual((n) => n - 1);
        setInProgress(false);
      });
  }

  return (
    <Modal
      opened={reportingMode}
      onClose={closeReportingMode}
      title={t("Board.Analysis.GenerateReport")}
    >
      <form
        onSubmit={form.onSubmit(
          () => analyze(),
          // Its message is inside the advanced options.
          (errors) => errors.novelty && setAdvanced(true),
        )}
      >
        <Stack>
          <Select
            allowDeselect={false}
            withAsterisk
            label={t("Common.Engine")}
            placeholder={t("Common.Select")}
            data={
              localEngines.map((engine) => {
                return {
                  value: engine.id,
                  label: engine.name,
                };
              }) ?? []
            }
            {...form.getInputProps("engine")}
          />
          <Button
            variant="subtle"
            color="gray"
            size="compact-md"
            style={{ alignSelf: "flex-start" }}
            aria-expanded={advanced}
            onClick={() => setAdvanced((open) => !open)}
            rightSection={
              <IconChevronDown
                size={16}
                style={{ transform: advanced ? "rotate(180deg)" : undefined }}
              />
            }
          >
            {t("Report.Advanced")}
          </Button>

          <Collapse expanded={advanced}>
            <Stack>
              <Group wrap="nowrap">
                <Select
                  allowDeselect={false}
                  comboboxProps={{
                    position: "bottom",
                    middlewares: { flip: false, shift: false },
                  }}
                  data={[
                    { label: t("GoMode.Depth"), value: "Depth" },
                    { label: t("Report.TimeLimit"), value: "Time" },
                    { label: t("GoMode.Nodes"), value: "Nodes" },
                  ]}
                  value={form.values.goMode.t}
                  onChange={(v) => {
                    if (v === form.values.goMode.t) return;
                    switch (v) {
                      case "Depth":
                        form.setFieldValue("goMode", { t: "Depth", c: 20 });
                        break;
                      case "Time":
                        form.setFieldValue("goMode", { t: "Time", c: DEFAULT_TIME });
                        break;
                      case "Nodes":
                        form.setFieldValue("goMode", { t: "Nodes", c: 1000000 });
                        break;
                    }
                  }}
                />
                <NumberInput
                  min={1}
                  value={form.values.goMode.c as number}
                  onChange={(v) =>
                    form.setFieldValue("goMode", {
                      ...(form.values.goMode as any),
                      c: (v || 1) as number,
                    })
                  }
                />
              </Group>

              <Checkbox
                label={t("Board.Analysis.Reversed")}
                description={t("Board.Analysis.Reversed.Desc")}
                {...form.getInputProps("reversed", { type: "checkbox" })}
              />

              <Checkbox
                label={t("Board.Analysis.AnnotateNovelties")}
                description={t("Board.Analysis.AnnotateNovelties.Desc")}
                {...form.getInputProps("novelty", { type: "checkbox" })}
              />

              <Checkbox
                label={t("Report.ApplyToTree")}
                description={t("Report.ApplyToTree.Desc")}
                {...form.getInputProps("applyToTree", { type: "checkbox" })}
              />

              <Checkbox
                disabled={!form.values.applyToTree}
                label={t("Board.Analysis.ShowVariations")}
                description={t("Report.MissVariations")}
                {...form.getInputProps("variations", { type: "checkbox" })}
              />
            </Stack>
          </Collapse>

          <Button type="submit" fullWidth>
            {t("Board.Analysis.Analyze")}
          </Button>
        </Stack>
      </form>
    </Modal>
  );
}

export default memo(ReportModal);
