import {
  ActionIcon,
  Button,
  Group,
  Modal,
  Paper,
  Progress,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  Tooltip,
} from "@mantine/core";
import {
  IconAdjustmentsHorizontal,
  IconCpu,
  IconPlayerPause,
  IconPlayerPlay,
  IconRefresh,
  IconPlayerStop,
} from "@tabler/icons-react";
import { useAtom, useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import useSWRImmutable from "swr/immutable";
import { commands, type EnginePriority } from "@/bindings";
import {
  analysisProgressAtom,
  analysisSettingsAtom,
  analysisSpeedAtom,
  QUEUE_PRIORITIES,
  speedKey,
  queueResourcesAtom,
  queuePausedAtom,
  batchAtom,
  resourceLimits,
  engineResources,
} from "@/utils/accounts/analysisSettings";
import { formatBytes } from "@/utils/accounts/retention";
import { ANALYSIS_WINDOW } from "@/utils/accounts/analysisPlan";

function ResourceFields() {
  const { t } = useTranslation();
  const [requested, set] = useAtom(queueResourcesAtom);
  const { data: memory } = useSWRImmutable("queue-memory-mb", () => commands.memorySize());
  const limits = resourceLimits(memory ?? 128);
  const values = engineResources(requested, limits);
  const sizes = Array.from({ length: Math.floor(Math.log2(limits.hashMb)) + 1 }, (_, i) => 2 ** i);
  return (
    <Stack gap={6}>
      <SimpleGrid cols={2}>
        <Select
          label={t("Queue.Threads")}
          allowDeselect={false}
          value={String(values.threads)}
          data={Array.from({ length: limits.threads }, (_, i) => String(i + 1))}
          onChange={(v) => v && set({ ...requested, threads: Number(v) })}
        />
        <Select
          label={t("Queue.Hash")}
          allowDeselect={false}
          disabled={!memory}
          value={String(values.hashMb)}
          data={sizes.map((n) => ({ value: String(n), label: n + " MB" }))}
          onChange={(v) => v && set({ ...requested, hashMb: Number(v) })}
        />
      </SimpleGrid>
      <Text size="xs" c="dimmed">
        {t("Queue.ResourceHint")}
      </Text>
    </Stack>
  );
}

export function AnalysisQueue({ expanded = false }: { expanded?: boolean }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [settings, set] = useAtom(analysisSettingsAtom);
  const [batch, setBatch] = useAtom(batchAtom);
  const [paused, setPaused] = useAtom(queuePausedAtom);
  const { coverage, status, error, bytes, pending } = useAtomValue(analysisProgressAtom);
  const { done, total } = Object.values(coverage).reduce(
    (a, b) => ({ done: a.done + b.done, total: a.total + b.total }),
    { done: 0, total: 0 },
  );
  const label = {
    idle: t("Queue.Idle"),
    loading: t("Common.Loading"),
    paused: t("Queue.Paused"),
    running: t("Queue.Running"),
    engine: t("Queue.Engine"),
    busy: t("Queue.Busy"),
    done: t("Queue.Done"),
    error: t("Queue.Error"),
  }[status];
  const queued = settings.enabled || batch !== null;
  const priority = settings.priority ?? "normal";
  const priorityLabels = {
    high: t("Queue.PriorityHigh"),
    normal: t("Queue.PriorityNormal"),
    low: t("Queue.PriorityLow"),
  };
  const priorityHints = {
    high: t("Queue.PriorityHighHint"),
    normal: t("Queue.PriorityNormalHint"),
    low: t("Queue.PriorityLowHint"),
  };
  const speed = useAtomValue(analysisSpeedAtom);
  const perMove = (ms: number) => {
    const stat = speed[speedKey(priority, ms)];
    if (!stat?.moves) return null;
    return t("Queue.PerMove", {
      seconds: (stat.ms / stat.moves / 1000).toLocaleString(i18n.language, {
        maximumFractionDigits: 1,
        minimumFractionDigits: 1,
      }),
    });
  };
  const toggle = paused ? t("Queue.Resume") : t("Queue.Pause");
  const automatic = (
    <Switch
      size="sm"
      label={t("Queue.Auto")}
      checked={settings.enabled}
      onChange={(e) => {
        const enabled = e.currentTarget.checked;
        set({ ...settings, enabled });
        if (enabled) setBatch(null);
        setPaused(false);
      }}
    />
  );

  const fields = (
    <>
      <ResourceFields />
      <Select
        label={t("Queue.Priority")}
        description={priorityHints[priority]}
        value={priority}
        data={QUEUE_PRIORITIES.map((p) => ({
          value: p,
          label: priorityLabels[p],
        }))}
        allowDeselect={false}
        onChange={(v) => v && set({ ...settings, priority: v as EnginePriority })}
      />
      <Select
        label={t("Queue.Time")}
        description={t("Queue.Adaptive")}
        value={String(settings.ms)}
        data={[500, 1000, 2000, 3000, 5000].map((ms) => {
          const avg = perMove(ms);
          return { value: String(ms), label: avg ? `${ms} ms · ${avg}` : ms + " ms" };
        })}
        allowDeselect={false}
        onChange={(v) => v && set({ ...settings, ms: Number(v) })}
      />
      <Select
        label={t("Queue.Window")}
        description={t("Queue.WindowHint")}
        value={String(settings.window === undefined ? ANALYSIS_WINDOW : settings.window)}
        data={[50, 100, 200, 300, 1000, null].map((n) => ({
          value: String(n),
          label: n === null ? t("Queue.All") : t("Queue.Last", { games: n }),
        }))}
        allowDeselect={false}
        onChange={(v) => v && set({ ...settings, window: v === "null" ? null : Number(v) })}
      />
      <Select
        label={t("Queue.Keep")}
        description={t("Queue.KeepHint")}
        value={String(settings.keep)}
        data={[0, 50, 100, 200, 500, 1000, 2000, 5000, null].map((n) => ({
          value: String(n),
          label:
            n === null
              ? t("Queue.All")
              : n === 0
                ? t("Queue.Favorites")
                : t("Queue.Last", { games: n }),
        }))}
        allowDeselect={false}
        onChange={(v) => v && set({ ...settings, keep: v === "null" ? null : Number(v) })}
      />
      <Switch
        label={t("Queue.Compress")}
        checked={settings.compress}
        onChange={(e) => set({ ...settings, compress: e.currentTarget.checked })}
      />
      <Group justify="space-between">
        <Text size="sm" c="dimmed">
          {t("Queue.Space")}
        </Text>
        <Text size="sm" fw={600}>
          {bytes ? formatBytes(bytes) : "0 KB"}
        </Text>
      </Group>
    </>
  );
  return (
    <Paper withBorder radius="md" p="md">
      <Stack gap="xs">
        <Group justify="space-between" gap={4} wrap="nowrap">
          <Group gap="xs">
            <IconCpu size={18} />
            <Text size="sm" fw={600}>
              {t("Queue.Title")}
            </Text>
          </Group>
          <Group gap={4} wrap="nowrap">
            {status === "error" && (
              <ActionIcon
                variant="light"
                aria-label={t("Queue.Retry")}
                onClick={() => window.dispatchEvent(new Event("analysis-refresh"))}
              >
                <IconRefresh size={16} />
              </ActionIcon>
            )}
            {batch !== null && (
              <Tooltip label={t("Queue.Stop")}>
                <ActionIcon
                  aria-label={t("Queue.Stop")}
                  variant="subtle"
                  color="gray"
                  onClick={() => {
                    setBatch(null);
                    setPaused(false);
                  }}
                >
                  <IconPlayerStop size={16} />
                </ActionIcon>
              </Tooltip>
            )}
            {queued && status !== "done" && (
              <Tooltip label={toggle}>
                <ActionIcon variant="light" aria-label={toggle} onClick={() => setPaused(!paused)}>
                  {paused ? <IconPlayerPlay size={16} /> : <IconPlayerPause size={16} />}
                </ActionIcon>
              </Tooltip>
            )}
            {!expanded && (
              <Tooltip label={t("Queue.Settings")}>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label={t("Queue.Settings")}
                  onClick={() => setOpen(true)}
                >
                  <IconAdjustmentsHorizontal size={18} />
                </ActionIcon>
              </Tooltip>
            )}
          </Group>
        </Group>
        <Group justify="space-between" gap={6}>
          <Text size="xs" c={status === "error" ? "red" : "dimmed"}>
            {label}
          </Text>
          <Text size="xs" fw={600}>
            {done} / {total}
          </Text>
        </Group>
        <Progress
          value={total ? (done / total) * 100 : 0}
          size="sm"
          animated={status === "running"}
          color={total && done === total ? "teal" : undefined}
        />
        {automatic}
        {queued && !paused && !!pending && (
          <Text size="xs" c="dimmed">
            {t("Queue.Queued", { games: pending })}
          </Text>
        )}
        {(!queued || paused) && (
          <Button
            size="xs"
            variant="light"
            disabled={!pending || status === "loading" || status === "busy"}
            leftSection={<IconPlayerPlay size={14} />}
            onClick={() => {
              if (!queued) setBatch("all");
              setPaused(false);
            }}
          >
            {t("Queue.AnalyzeAll", { games: pending ?? 0 })}
          </Button>
        )}
        {error && (
          <Text size="xs" c="red" style={{ overflowWrap: "anywhere" }}>
            {error}
          </Text>
        )}
      </Stack>
      {expanded ? (
        <Stack mt="md">{fields}</Stack>
      ) : (
        <Modal opened={open} onClose={() => setOpen(false)} title={t("Queue.Settings")} centered>
          <Stack>
            {automatic}
            {fields}
            <Button variant="light" onClick={() => setOpen(false)}>
              {t("Common.Close")}
            </Button>
          </Stack>
        </Modal>
      )}
    </Paper>
  );
}
