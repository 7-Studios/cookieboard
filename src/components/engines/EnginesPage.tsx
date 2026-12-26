import {
  ActionIcon,
  Button,
  Card,
  Center,
  Checkbox,
  Collapse,
  Divider,
  FileInput,
  Group,
  JsonInput,
  Modal,
  NumberInput,
  ScrollArea,
  Select,
  SimpleGrid,
  Space,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Title,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { useToggle } from "@mantine/hooks";
import {
  IconChevronDown,
  IconCloud,
  IconCopy,
  IconCpu,
  IconFolder,
  IconPhotoPlus,
  IconPlus,
} from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { platform } from "@tauri-apps/plugin-os";
import { open } from "@tauri-apps/plugin-dialog";
import { useAtom } from "jotai";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWRImmutable from "swr/immutable";
import { match, P } from "ts-pattern";
import { commands } from "@/bindings";
import { Route } from "@/routes/engines";
import { enginesAtom } from "@/state/atoms";
import { bundledEngineSettings } from "@/utils/bundledEngine";
import {
  type Engine,
  type EngineSettings,
  engineSchema,
  requiredEngineSettings,
} from "@/utils/engines";
import { formatBytes } from "@/utils/format";
import { unwrap } from "@/utils/unwrap";
import ConfirmModal from "../common/ConfirmModal";
import GoModeInput from "../common/GoModeInput";
import LocalImage from "../common/LocalImage";
import OpenFolderButton from "../common/OpenFolderButton";
import CoresSlider from "../panels/analysis/CoresSlider";
import LinesSlider from "../panels/analysis/LinesSlider";
import AddEngine from "./AddEngine";
import classes from "./EnginesPage.module.css";

type SettingValue = EngineSettings[number]["value"];

export default function EnginesPage() {
  const { t } = useTranslation();

  const [engines, setEngines] = useAtom(enginesAtom);
  const enginesList = engines ?? [];
  const [opened, setOpened] = useState(false);
  const { selected: requested } = Route.useSearch();
  const navigate = useNavigate();
  const setSelected = (v: number | null) => {
    navigate({ to: "/engines", search: { selected: v ?? undefined } });
  };
  const selected = requested !== undefined && enginesList[requested] ? requested : 0;
  const engine: Engine | undefined = enginesList[selected];

  return (
    <Stack h="100%" gap="md" p="lg">
      <AddEngine opened={opened} setOpened={setOpened} />
      <Group justify="space-between">
        <Group gap="xs">
          <Title>{t("Engines.Title")}</Title>
          <OpenFolderButton base="Engines" folder="engines" />
        </Group>
        <Button leftSection={<IconPlus size="1rem" />} onClick={() => setOpened(true)}>
          {t("Engines.Add.Title")}
        </Button>
      </Group>
      {engine ? (
        <div className={classes.layout}>
          <ScrollArea>
            <Stack gap="xs">
              {enginesList.map((item, index) => (
                <UnstyledButton
                  key={item.id}
                  className={classes.engine}
                  aria-current={index === selected}
                  onClick={() => setSelected(index)}
                >
                  <EngineName engine={item} />
                </UnstyledButton>
              ))}
            </Stack>
          </ScrollArea>
          <Card withBorder p={0} className={classes.details}>
            <EngineDetails
              key={engine.id}
              engine={engine}
              setEngine={(update) =>
                setEngines(async (prev) =>
                  (await prev).map((e) => (e.id === engine.id ? update(e) : e)),
                )
              }
              onDuplicate={() => {
                setEngines(async (prev) => {
                  const copy = [...(await prev)];
                  copy.splice(selected + 1, 0, {
                    ...engine,
                    id: crypto.randomUUID(),
                    name: t("Engines.CopyName", { name: engine.name }),
                  });
                  return copy;
                });
                setSelected(selected + 1);
              }}
              onRemove={() => {
                setEngines(async (prev) => (await prev).filter((e) => e.id !== engine.id));
                setSelected(null);
              }}
            />
          </Card>
        </div>
      ) : (
        <Center flex={1}>
          <Stack align="center" gap="sm">
            <ThemeIcon size={64} radius="100%" variant="light" color="gray">
              <IconCpu size={32} />
            </ThemeIcon>
            <Text fw={500}>{t("Engines.Empty.NoInstalled")}</Text>
            <Text c="dimmed" size="sm">
              {t("Engines.Empty.AddHint")}
            </Text>
          </Stack>
        </Center>
      )}
    </Stack>
  );
}

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Group justify="space-between" gap="md">
      <div className={classes.settingText}>
        <Text>{title}</Text>
        {description && (
          <Text size="xs" c="dimmed">
            {description}
          </Text>
        )}
      </div>
      {children}
    </Group>
  );
}

function EngineDetails({
  engine,
  setEngine,
  onDuplicate,
  onRemove,
}: {
  engine: Engine;
  setEngine: (update: (engine: Engine) => Engine) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const local = engine.type === "local";
  const [advanced, setAdvanced] = useState(false);
  const [deleteModal, toggleDeleteModal] = useToggle();
  const [jsonModal, toggleJSONModal] = useToggle();

  const { data: options } = useSWRImmutable(
    local ? ["engine-config", engine.path] : null,
    async ([, path]) => unwrap(await commands.getEngineConfig(path)).options,
  );

  // Engines added without their basic settings get the engine's own defaults.
  useEffect(() => {
    const current = engine.settings ?? [];
    const missing = engineDefaults(options).filter(
      (option) => !current.some((setting) => setting.name === option.name),
    );
    if (missing.length > 0) {
      setEngine((e) => ({ ...e, settings: [...(e.settings ?? []), ...missing] }));
    }
  }, [options]);

  // Some engines (Leela) manage their own memory and have no such option.
  const hasMemory = [...(engine.settings ?? []), ...engineDefaults(options)].some(
    (setting) => setting.name === "Hash",
  );
  const valueOf = (name: string) => engine.settings?.find((s) => s.name === name)?.value;

  function setSetting(name: string, value: SettingValue, def?: SettingValue) {
    setEngine((e) => {
      const rest = (e.settings ?? []).filter((setting) => setting.name !== name);
      const keep = value !== def || requiredEngineSettings.includes(name);
      return { ...e, settings: keep ? [...rest, { name, value }] : rest };
    });
  }

  return (
    <Stack p="lg" gap="lg">
      <EngineName engine={engine} detailed />
      <Divider />

      {local && (
        <>
          {hasMemory && (
            <SettingRow
              title={t("Engines.Settings.Memory")}
              description={t("Engines.Settings.Memory.Desc")}
            >
              <MemorySelect
                value={Number(valueOf("Hash") || 16)}
                setValue={(v) => setSetting("Hash", v)}
              />
            </SettingRow>
          )}
          <SettingRow
            title={t("Engines.Settings.NumOfThreads")}
            description={t("Engines.Settings.Threads.Desc")}
          >
            <CoresSlider
              size="md"
              value={Number(valueOf("Threads") || 1)}
              setValue={(v) => setSetting("Threads", v)}
            />
          </SettingRow>
        </>
      )}
      <SettingRow
        title={t("Engines.Settings.NumOfLines")}
        description={t("Engines.Settings.Lines.Desc")}
      >
        <LinesSlider
          size="md"
          value={Number(valueOf("MultiPV") || 1)}
          setValue={(v) => setSetting("MultiPV", v)}
        />
      </SettingRow>

      <Divider />

      <Group justify="space-between">
        <Button
          variant="subtle"
          color="gray"
          size="compact-md"
          aria-expanded={advanced}
          onClick={() => setAdvanced((open) => !open)}
          rightSection={
            <IconChevronDown
              size={16}
              style={{ transform: advanced ? "rotate(180deg)" : undefined }}
            />
          }
        >
          {t("Engines.Settings.AdvancedSettings")}
        </Button>
        <Button
          variant="subtle"
          c="red"
          size="compact-md"
          onClick={() => (local ? toggleDeleteModal() : onRemove())}
        >
          {t("Common.Remove")}
        </Button>
      </Group>

      <Collapse expanded={advanced}>
        <Stack gap="lg">
          <Group align="end">
            <TextInput
              flex={1}
              miw="10rem"
              label={t("Common.Name")}
              value={engine.name}
              onChange={(e) => {
                const name = e.currentTarget.value;
                setEngine((prev) => ({ ...prev, name }));
              }}
            />
            {local && (
              <>
                <TextInput
                  label={t("Common.Version")}
                  w="6rem"
                  value={engine.version}
                  placeholder="?"
                  onChange={(e) => {
                    const version = e.currentTarget.value;
                    setEngine((prev) => ({ ...prev, version }));
                  }}
                />
                <NumberInput
                  label="Elo"
                  w="7rem"
                  value={engine.elo || undefined}
                  min={0}
                  placeholder={t("Common.Unknown")}
                  onChange={(v) =>
                    setEngine((prev) => ({ ...prev, elo: typeof v === "number" ? v : undefined }))
                  }
                />
                <Tooltip label={t("Engines.Add.ImageFile")}>
                  <ActionIcon
                    variant="default"
                    size="input-sm"
                    aria-label={t("Engines.Add.ImageFile")}
                    onClick={async () => {
                      const image = await open({ title: t("Engines.Add.ImageFile") });
                      if (typeof image === "string") setEngine((prev) => ({ ...prev, image }));
                    }}
                  >
                    <IconPhotoPlus size="1.1rem" />
                  </ActionIcon>
                </Tooltip>
              </>
            )}
          </Group>

          {local && (
            <>
              <SettingRow title={t("Engines.Settings.SearchSettings")}>
                <GoModeInput
                  goMode={engine.go || null}
                  setGoMode={(go) => setEngine((prev) => ({ ...prev, go }))}
                />
              </SettingRow>
              <EngineOptions options={options} settings={engine.settings} setSetting={setSetting} />
              <Text size="xs" c="dimmed" className={classes.path}>
                {engine.path}
              </Text>
              <Group>
                <Button variant="default" onClick={() => toggleJSONModal(true)}>
                  {t("Engines.Settings.EditJSON")}
                </Button>
                <Button
                  variant="default"
                  onClick={() => {
                    const settings = engine.bundled
                      ? bundledEngineSettings()
                      : engineDefaults(options);
                    if (settings.length > 0) setEngine((prev) => ({ ...prev, settings }));
                  }}
                >
                  {t("Engines.Settings.Reset")}
                </Button>
                <Button
                  leftSection={<IconCopy size="1rem" />}
                  variant="default"
                  onClick={onDuplicate}
                >
                  {t("Common.Duplicate")}
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Collapse>

      <ConfirmModal
        title={t("Engines.Remove.Title")}
        description={t("Engines.Remove.Message")}
        opened={deleteModal}
        onClose={toggleDeleteModal}
        onConfirm={() => {
          toggleDeleteModal();
          onRemove();
        }}
        confirmLabel={t("Common.Remove")}
      />
      <JSONModal
        opened={jsonModal}
        toggleOpened={toggleJSONModal}
        engine={engine}
        // The id picks the engine in the list, so it is not editable.
        setEngine={(v) => setEngine((prev) => ({ ...v, id: prev.id }))}
      />
    </Stack>
  );
}

type UciOptions = Extract<
  Awaited<ReturnType<typeof commands.getEngineConfig>>,
  { status: "ok" }
>["data"]["options"];

/** The engine's own defaults for the settings every engine needs. */
function engineDefaults(options: UciOptions | undefined): EngineSettings {
  return (options ?? [])
    .filter((option) => requiredEngineSettings.includes(option.value.name))
    .filter((option) => option.type !== "button")
    .map((option) => ({ name: option.value.name, value: option.value.default as SettingValue }));
}

function MemorySelect({ value, setValue }: { value: number; setValue: (v: number) => void }) {
  const { t } = useTranslation();
  const { data: memory } = useSWRImmutable("memory-size", () => commands.memorySize());
  // Up to half of the computer's memory, in steps that engines like.
  const sizes = Array.from({ length: 16 }, (_, i) => 2 ** (i + 4)).filter(
    (size) => size <= Math.max((memory ?? 0) / 2, 512),
  );
  if (!sizes.includes(value)) sizes.push(value);

  return (
    <Select
      w="8rem"
      allowDeselect={false}
      aria-label={t("Engines.Settings.Memory")}
      data={sizes
        .sort((a, b) => a - b)
        .map((size) => ({ value: String(size), label: formatBytes(size * 1024 * 1024) }))}
      value={String(value)}
      onChange={(v) => v && setValue(Number(v))}
    />
  );
}

/** Every other option the engine offers, under its own (UCI) name. */
function EngineOptions({
  options,
  settings,
  setSetting,
}: {
  options: UciOptions | undefined;
  settings: Engine["settings"];
  setSetting: (name: string, value: SettingValue, def: SettingValue) => void;
}) {
  const { t } = useTranslation();
  const syzygyPathSeparator = platform() === "windows" ? ";" : ":";

  const completeOptions = (options ?? [])
    .filter((option) => option.type !== "button")
    .filter((option) => !requiredEngineSettings.includes(option.value.name))
    .map((option) => {
      const setting = settings?.find((setting) => setting.name === option.value.name);
      return {
        ...option,
        value: {
          ...option.value,
          value: setting?.value !== undefined ? setting.value : option.value.default,
        },
      };
    });

  return (
    <>
      <SimpleGrid cols={2}>
        {completeOptions
          .filter((option: { type: string }) => option.type !== "check")
          .map((option: any) => {
            return match(option)
              .with({ type: "spin", value: P.select() }, (v: any) => {
                return (
                  <NumberInput
                    key={v.name}
                    label={v.name}
                    min={Number(v.min)}
                    max={Number(v.max)}
                    value={Number(v.value)}
                    onChange={(e) => setSetting(v.name, e, Number(v.default))}
                  />
                );
              })
              .with({ type: "combo", value: P.select() }, (v: any) => {
                return (
                  <Select
                    key={v.name}
                    label={v.name}
                    data={v.var}
                    value={v.value}
                    onChange={(e) => setSetting(v.name, e, v.default)}
                  />
                );
              })
              .with({ type: "string", value: P.select() }, (v: any) => {
                if (v.name.toLowerCase() === "syzygypath") {
                  return (
                    <Group key={v.name} align="end" wrap="nowrap">
                      <TextInput
                        flex={1}
                        label={v.name}
                        placeholder={`/path/to/tb${syzygyPathSeparator}/path/to/tb2`}
                        value={v.value || ""}
                        onChange={(e) => setSetting(v.name, e.currentTarget.value, v.default)}
                      />
                      <Button
                        variant="default"
                        leftSection={<IconFolder size="1rem" />}
                        onClick={async () => {
                          const selected = await open({
                            multiple: true,
                            directory: true,
                          });
                          if (!selected) return;

                          const directories = Array.isArray(selected) ? selected : [selected];
                          setSetting(v.name, directories.join(syzygyPathSeparator), v.default);
                        }}
                      >
                        {t("Common.Open")}
                      </Button>
                    </Group>
                  );
                }
                if (v.name.toLowerCase().includes("file")) {
                  const file = v.value ? new File([v.value], v.value) : null;
                  return (
                    <FileInput
                      key={v.name}
                      clearable
                      label={v.name}
                      value={file}
                      onClick={async () => {
                        const selected = await open({
                          multiple: false,
                        });
                        if (!selected) return;
                        setSetting(v.name, selected as string, v.default);
                      }}
                      onChange={(e) => {
                        if (e === null) {
                          setSetting(v.name, null, v.default);
                        }
                      }}
                    />
                  );
                }
                return (
                  <TextInput
                    key={v.name}
                    label={v.name}
                    value={v.value || ""}
                    onChange={(e) => setSetting(v.name, e.currentTarget.value, v.default)}
                  />
                );
              })
              .otherwise(() => null);
          })}
      </SimpleGrid>
      <SimpleGrid cols={2}>
        {completeOptions
          .filter((option) => option.type === "check")
          .map((o) => {
            return (
              <Checkbox
                key={o.value.name}
                label={o.value.name}
                checked={!!o.value.value}
                disabled={o.value.name === "UCI_Chess960"}
                onChange={(e) =>
                  setSetting(o.value.name, e.currentTarget.checked, o.value.default as boolean)
                }
              />
            );
          })}
      </SimpleGrid>
    </>
  );
}

function JSONModal({
  opened,
  toggleOpened,
  engine,
  setEngine,
}: {
  opened: boolean;
  toggleOpened: () => void;
  engine: Engine;
  setEngine: (v: Engine) => void;
}) {
  const { t } = useTranslation();

  const [value, setValue] = useState(JSON.stringify(engine, null, 2));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (opened) {
      setValue(JSON.stringify(engine, null, 2));
      setError(null);
    }
  }, [opened, engine]);

  return (
    <Modal opened={opened} onClose={toggleOpened} title={t("Engines.Settings.EditJSON")} size="xl">
      <JsonInput
        autosize
        value={value}
        onChange={(e) => {
          setValue(e);
          setError(null);
        }}
        error={error}
      />
      <Space h="md" />
      <Button
        onClick={() => {
          const parseRes = engineSchema.safeParse(JSON.parse(value));
          if (parseRes.success) {
            setEngine(parseRes.data);
            setError(null);
            toggleOpened();
          } else {
            setError(t("Engines.Settings.InvalidJSON")); // TODO: show better error message
          }
        }}
      >
        {t("Common.Save")}
      </Button>
    </Modal>
  );
}

function EngineName({ engine, detailed }: { engine: Engine; detailed?: boolean }) {
  const { t } = useTranslation();
  const { data: fileExists } = useSWRImmutable(
    engine.type === "local" ? ["file-exists", engine.path] : null,
    async ([, path]) => {
      const res = await commands.fileExists(path);
      return res.status === "ok" && res.data;
    },
  );
  const missing = fileExists === false;
  const [brokenImage, setBrokenImage] = useState<string | null>(null);

  const facts = (
    engine.type !== "local"
      ? [detailed ? engine.url : t("Engines.Add.Cloud")]
      : [
          engine.version && `${t("Common.Version")} ${engine.version}`,
          detailed && engine.elo && `${engine.elo} Elo`,
          (detailed || !engine.version) &&
            t(engine.bundled ? "Engines.Included" : "Engines.InstalledByYou"),
        ]
  ).filter(Boolean);

  return (
    <Group wrap="nowrap" gap="sm">
      {engine.image && engine.image !== brokenImage ? (
        <LocalImage
          src={engine.image}
          alt=""
          h="2.5rem"
          w="2.5rem"
          fit="contain"
          flex="none"
          onError={() => setBrokenImage(engine.image ?? null)}
        />
      ) : (
        <ThemeIcon size="2.5rem" variant="light" flex="none">
          {engine.type === "local" ? <IconCpu size="1.4rem" /> : <IconCloud size="1.4rem" />}
        </ThemeIcon>
      )}
      <div className={classes.name}>
        <Text fw={600} size={detailed ? "lg" : undefined} truncate>
          {engine.name}
        </Text>
        <Text size="xs" c={missing ? "red" : "dimmed"} truncate={!detailed}>
          {missing ? t("Engines.FileMissing") : facts.join(" · ")}
        </Text>
      </div>
    </Group>
  );
}
