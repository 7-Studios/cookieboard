import {
  ActionIcon,
  Badge,
  Card,
  Group,
  Popover,
  Progress,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import {
  IconArrowDownRight,
  IconArrowRight,
  IconArrowUpRight,
  IconAdjustmentsHorizontal,
  IconCircleCheckFilled,
  IconCloudDownload,
  type IconProps,
  IconRefresh,
  IconTrash,
} from "@tabler/icons-react";
import { analysisProgressAtom } from "@/utils/accounts/analysisSettings";
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DatabaseInfo } from "@/bindings";
import { events } from "@/bindings";
import { getDatabases } from "@/utils/db";
import { capitalize } from "@/utils/format";
import { useAvatar } from "@/utils/accounts/avatars";
import {
  estimatedSyncBytes,
  formatBytes,
  KEEP_CHOICES,
  type KeepLimit,
} from "@/utils/accounts/retention";
import {
  accountSyncKey,
  accountSyncSettingsAtom,
  DEFAULT_SYNC_SETTING,
} from "@/utils/accounts/syncSettings";
import { syncingAccountsAtom, useAccountSync } from "@/utils/accounts/useAccountSync";
import { startupSyncingAtom } from "@/utils/accounts/useStartupSync";
import LichessLogo from "./LichessLogo";

interface AccountCardProps {
  type: "lichess" | "chesscom";
  database: DatabaseInfo | null;
  title: string;
  updatedAt: number;
  total: number;
  stats: {
    value: number;
    label: string;
    diff?: number;
  }[];
  logout: () => void;
  reload: () => void;
  setDatabases: (databases: DatabaseInfo[]) => void;
  token?: string;
}

export function AccountCard({
  type,
  database,
  title,
  updatedAt,
  total,
  stats,
  logout,
  reload,
  setDatabases,
  token,
}: AccountCardProps) {
  const { t, i18n } = useTranslation();
  const items = stats.map((stat) => {
    let color = "gray.5";
    let DiffIcon: React.FC<IconProps> = IconArrowRight;
    if (stat.diff) {
      const sign = Math.sign(stat.diff);
      if (sign === 1) {
        DiffIcon = IconArrowUpRight;
        color = "green";
      } else {
        DiffIcon = IconArrowDownRight;
        color = "red";
      }
    }
    return (
      <Group key={stat.label} justify="space-between" wrap="nowrap">
        <Text size="xs" c="dimmed" fw={700} tt="uppercase">
          {capitalize(stat.label)}
        </Text>
        <Group gap={4}>
          {stat.diff !== undefined && stat.diff !== 0 && (
            <Badge color={color} variant="light" size="xs" leftSection={<DiffIcon size="0.8rem" />}>
              {Math.abs(stat.diff)}
            </Badge>
          )}
          <Text fw={700} size="sm">
            {stat.value}
          </Text>
        </Group>
      </Group>
    );
  });
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const syncAccount = useAccountSync();

  useEffect(() => {
    const unlisten = events.progressEvent.listen(async (e) => {
      if (e.payload.id === `${type}_${title}`) {
        setProgress(e.payload.progress);
        if (e.payload.finished) {
          setLoading(false);
          setDatabases(await getDatabases());
        } else {
          setLoading(true);
        }
      }
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, [setDatabases]);

  const downloadedGames = database?.type === "success" ? database.game_count : 0;
  const effectiveTotal = Math.max(total, downloadedGames);
  const percentage =
    effectiveTotal === 0 ? "0.00" : ((downloadedGames / effectiveTotal) * 100).toFixed(2);

  const avatar = useAvatar(title, type === "chesscom");

  const [syncSettings, setSyncSettings] = useAtom(accountSyncSettingsAtom);
  const syncKey = accountSyncKey(type, title);
  const coverage = useAtomValue(analysisProgressAtom).coverage[syncKey];
  const syncSetting = syncSettings[syncKey] ?? DEFAULT_SYNC_SETTING;
  const startupSyncing = useAtomValue(startupSyncingAtom);
  // Also a download started before this screen was opened again, or on another one.
  const syncing = useAtomValue(syncingAccountsAtom).includes(syncKey);
  const busy = loading || syncing || startupSyncing.includes(syncKey);
  const keepValue = (keep: KeepLimit) => (keep === null ? "all" : String(keep));
  const keepOptions = KEEP_CHOICES.map((keep) => {
    const games = keep === null ? effectiveTotal : Math.min(keep, effectiveTotal || keep);
    const size = formatBytes(estimatedSyncBytes(type, games));
    return {
      value: keepValue(keep),
      label:
        keep === null
          ? t("Home.Accounts.SyncKeepAll", { games: effectiveTotal, size })
          : t("Home.Accounts.SyncKeepRecent", { games: keep, size }),
    };
  });

  return (
    <Card withBorder radius="md" padding="lg">
      <Card.Section withBorder inheritPadding py="xs">
        <Group justify="space-between">
          <Group>
            {type === "lichess" ? (
              <LichessLogo />
            ) : (
              <img width={30} height={30} src="/chesscom.png" alt="chess.com" />
            )}
            {avatar && (
              <img
                width={30}
                height={30}
                src={avatar}
                alt=""
                style={{ borderRadius: 6, objectFit: "cover" }}
              />
            )}
            <Text fw={600} size="sm">
              {title}
            </Text>
            {type === "lichess" && token && (
              <Tooltip label={t("Home.Accounts.Authenticated")}>
                <Text c="green" lh={0} style={{ cursor: "default" }}>
                  <IconCircleCheckFilled size="1.1rem" />
                </Text>
              </Tooltip>
            )}
          </Group>
          <Group gap={4}>
            <Tooltip label={t("Home.Accounts.UpdateStats")}>
              <ActionIcon variant="subtle" color="gray" onClick={() => reload()}>
                <IconRefresh size="1rem" />
              </ActionIcon>
            </Tooltip>
            <Popover width={300} position="bottom-end" withArrow shadow="md">
              <Popover.Target>
                <Tooltip label={t("Home.Accounts.SyncSettings")}>
                  <ActionIcon variant="subtle" color="gray" disabled={busy}>
                    <IconAdjustmentsHorizontal size="1rem" />
                  </ActionIcon>
                </Tooltip>
              </Popover.Target>
              <Popover.Dropdown>
                <Stack gap="xs">
                  <Select
                    label={t("Home.Accounts.SyncKeep")}
                    data={keepOptions}
                    value={keepValue(syncSetting.keep)}
                    allowDeselect={false}
                    comboboxProps={{ withinPortal: false }}
                    onChange={(value) => {
                      if (!value) return;
                      const keep = value === "all" ? null : Number(value);
                      setSyncSettings((prev) => ({
                        ...prev,
                        [syncKey]: { ...(prev[syncKey] ?? DEFAULT_SYNC_SETTING), keep },
                      }));
                    }}
                  />
                  <Text size="xs" c="dimmed">
                    {t("Home.Accounts.SyncKeepDesc")}
                  </Text>
                </Stack>
              </Popover.Dropdown>
            </Popover>
            <Tooltip label={t("Home.Accounts.SyncGames")} multiline w={260}>
              <ActionIcon
                variant="subtle"
                color="gray"
                loading={busy}
                disabled={busy}
                onClick={async () => {
                  setLoading(true);
                  try {
                    await syncAccount({ type, title, database, total, token, setProgress });
                  } catch (e) {
                    console.error(e);
                  }
                  setLoading(false);
                }}
              >
                <IconCloudDownload size="1rem" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("Home.Accounts.RemoveAccount")}>
              <ActionIcon variant="subtle" color="red" onClick={() => logout()}>
                <IconTrash size="1rem" />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Group>
      </Card.Section>

      <Card.Section inheritPadding py="md">
        <SimpleGrid cols={1} spacing="xs">
          {items}
        </SimpleGrid>
      </Card.Section>

      <Card.Section inheritPadding pb="sm">
        <Stack gap={4}>
          <Group justify="space-between">
            <Text size="xs" c="dimmed">
              {t("Common.Games")}
            </Text>
            <Text size="xs" fw={500}>
              {downloadedGames} / {effectiveTotal}
            </Text>
          </Group>
          <Progress
            value={loading ? 100 : (downloadedGames / effectiveTotal) * 100}
            size="sm"
            striped={loading}
            animated={loading}
          />
          {coverage && (
            <Group justify="space-between" mt={6}>
              <Text size="xs" c="dimmed">
                {t("Queue.Coverage")}
              </Text>
              <Text size="xs" fw={500}>
                {coverage.done} / {coverage.total}
              </Text>
            </Group>
          )}
          <Group justify="space-between" mt={4}>
            <Text size="xs" c="dimmed">
              {t("Home.Accounts.LastUpdate", {
                date: new Date(updatedAt).toLocaleDateString(i18n.resolvedLanguage),
                interpolation: { escapeValue: false },
              })}
            </Text>
            {loading && progress && (
              <Text size="xs" c="dimmed">
                {progress.toFixed(0)}%
              </Text>
            )}
          </Group>
        </Stack>
      </Card.Section>
    </Card>
  );
}
