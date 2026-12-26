import { ActionIcon, Button, Checkbox, Group, Paper, Stack, Text, Tooltip } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconArrowsDiff, IconFolderOpen, IconTrash } from "@tabler/icons-react";
import cx from "clsx";
import dayjs from "dayjs";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR, { mutate } from "swr";
import ConfirmModal from "@/components/common/ConfirmModal";
import { formatGoMode, type GameReport, type ReportListEntry } from "@/utils/reports/format";
import { deleteReport, listReports, loadReport, reportsKey } from "@/utils/reports/storage";
import CompareReportsModal from "./CompareReportsModal";
import classes from "./report.module.css";

/** Saved reports for the open game: open, delete and compare. */
export function SavedReports({
  gameHash,
  activeId,
  onOpen,
  onDeleted,
}: {
  gameHash: string | null;
  activeId: string | null;
  onOpen: (report: GameReport) => void;
  onDeleted: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { data: reports } = useSWR(gameHash ? reportsKey(gameHash) : null, () =>
    listReports(gameHash!),
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [toDelete, setToDelete] = useState<ReportListEntry | null>(null);
  const [comparing, setComparing] = useState(false);

  const fail = (e: unknown) =>
    notifications.show({
      title: t("Common.Error"),
      message: e instanceof Error ? e.message : String(e),
      color: "red",
    });

  const open = (entry: ReportListEntry) =>
    loadReport(entry.gameHash, entry.id).then(onOpen).catch(fail);

  const toggle = (id: string) =>
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(-2),
    );

  const items = reports ?? [];
  const selectedEntries = items.filter((r) => selected.includes(r.id));

  return (
    <Paper withBorder p="md">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text fw={700}>{t("Report.Saved")}</Text>
          <Button
            size="compact-sm"
            variant="light"
            leftSection={<IconArrowsDiff size="0.9rem" />}
            disabled={selectedEntries.length !== 2}
            onClick={() => setComparing(true)}
          >
            {t("Report.Compare")}
          </Button>
        </Group>
        {items.length === 0 ? (
          <Text size="sm" c="dimmed">
            {t("Report.NoSaved")}
          </Text>
        ) : (
          <>
            <Text size="xs" c="dimmed">
              {t("Report.CompareHint")}
            </Text>
            {items.map((r) => (
              <div
                key={r.id}
                className={cx(classes.savedItem, { [classes.savedActive]: r.id === activeId })}
              >
                <Checkbox
                  size="xs"
                  checked={selected.includes(r.id)}
                  onChange={() => toggle(r.id)}
                  aria-label={t("Report.SelectForCompare")}
                />
                <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
                  <Text size="sm" fw={600} truncate>
                    {r.engineName}
                  </Text>
                  <Text size="xs" c="dimmed" truncate>
                    {dayjs(r.createdAt).format("DD/MM/YYYY HH:mm")} ·{" "}
                    {formatGoMode(r.goMode, r.adaptive, t)} · {r.whiteAccuracy.toFixed(1)} /{" "}
                    {r.blackAccuracy.toFixed(1)}
                  </Text>
                </Stack>
                <Tooltip label={t("Report.Open")}>
                  <ActionIcon onClick={() => open(r)} aria-label={t("Report.Open")}>
                    <IconFolderOpen size="1.05rem" />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label={t("Common.Delete")}>
                  <ActionIcon onClick={() => setToDelete(r)} aria-label={t("Common.Delete")}>
                    <IconTrash size="1.05rem" />
                  </ActionIcon>
                </Tooltip>
              </div>
            ))}
          </>
        )}
      </Stack>

      <ConfirmModal
        title={t("Report.DeleteTitle")}
        description={t("Report.DeleteDesc", {
          engine: toDelete?.engineName ?? "",
          date: toDelete ? dayjs(toDelete.createdAt).format("DD/MM/YYYY HH:mm") : "",
        })}
        opened={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => {
          const entry = toDelete!;
          setToDelete(null);
          deleteReport(entry.gameHash, entry.id)
            .then(() => {
              setSelected((prev) => prev.filter((x) => x !== entry.id));
              onDeleted(entry.id);
              return mutate(reportsKey(entry.gameHash));
            })
            .catch(fail);
        }}
      />

      {comparing && selectedEntries.length === 2 && (
        <CompareReportsModal
          left={selectedEntries[0]}
          right={selectedEntries[1]}
          onClose={() => setComparing(false)}
        />
      )}
    </Paper>
  );
}
