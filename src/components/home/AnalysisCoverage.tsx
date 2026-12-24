import { Button, Group, Text } from "@mantine/core";
import { IconCpu, IconPlayerPause, IconPlayerPlay, IconRefresh } from "@tabler/icons-react";
import { useAtom, useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import {
  analysisProgressAtom,
  analysisSettingsAtom,
  batchAtom,
  queuePausedAtom,
} from "@/utils/accounts/analysisSettings";

/** How many recent games are analyzed, and a button for the ones that are not. */
export function AnalysisCoverage() {
  const { t } = useTranslation();
  const { enabled } = useAtomValue(analysisSettingsAtom);
  const [batch, setBatch] = useAtom(batchAtom);
  const [paused, setPaused] = useAtom(queuePausedAtom);
  const { coverage, status, pending = 0 } = useAtomValue(analysisProgressAtom);
  const accounts = Object.values(coverage);
  const done = accounts.reduce((n, c) => n + c.done, 0);
  const total = accounts.reduce((n, c) => n + c.total, 0);
  if (!total) return null;
  const queued = enabled || batch !== null;
  return (
    <Group gap="sm" wrap="nowrap">
      <Text size="sm" c={status === "error" ? "var(--cb-error)" : "dimmed"}>
        {status === "error"
          ? t("Queue.Error")
          : status === "engine"
            ? t("Queue.Engine")
            : t("Stats.Coverage", { done, total })}
      </Text>
      {status === "error" ? (
        <Button
          variant="default"
          leftSection={<IconRefresh size={17} />}
          onClick={() => window.dispatchEvent(new Event("analysis-refresh"))}
        >
          {t("Queue.Retry")}
        </Button>
      ) : pending > 0 && queued && !paused ? (
        <Button
          variant="default"
          leftSection={<IconPlayerPause size={17} />}
          onClick={() => setPaused(true)}
        >
          {t("Stats.Pause")}
        </Button>
      ) : pending > 0 ? (
        <Button
          variant="default"
          leftSection={paused && queued ? <IconPlayerPlay size={17} /> : <IconCpu size={17} />}
          disabled={status === "loading" || status === "busy" || status === "engine"}
          onClick={() => {
            if (!queued) setBatch("all");
            setPaused(false);
          }}
        >
          {t("Stats.AnalyzeMore", { n: pending })}
        </Button>
      ) : null}
    </Group>
  );
}
