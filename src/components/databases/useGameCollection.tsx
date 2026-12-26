import {
  ActionIcon,
  Button,
  Group,
  Menu,
  Modal,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { IconChevronDown, IconCopy, IconDownload, IconTrash, IconX } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { useState, type ChangeEvent } from "react";
import useSWR, { useSWRConfig } from "swr";
import { useTranslation } from "react-i18next";
import { translateError } from "@/utils/backendErrors";
import { formatNumber } from "@/utils/format";
import type { GameQuery, NormalizedGame } from "@/bindings";
import { getDatabases, normalizeGameQuery } from "@/utils/db";
import { getDatabasesDir } from "@/utils/directories";

export function collectionKey(file: string, query: GameQuery) {
  const { options: _, ...filters } = normalizeGameQuery(query);
  return JSON.stringify([file, filters]);
}

export function useGameCollection(
  file: string,
  query: GameQuery,
  games: NormalizedGame[],
  loading: boolean,
  onDeleted?: () => void,
  totalCount?: number | null,
) {
  const { t } = useTranslation();
  const key = collectionKey(file, query);
  // In all-matching mode, ids contains only the exceptions. Selecting a large
  // result set never needs to enumerate or transfer its IDs to the frontend.
  const [selection, setSelection] = useState<{ key: string; all: boolean; ids: number[] }>({
    key,
    all: false,
    ids: [],
  });
  if (selection.key !== key) setSelection({ key, all: false, ids: [] });
  const ids = selection.key === key ? selection.ids : [];
  const all = selection.key === key && selection.all;
  const idSet = new Set(ids);
  const selectedCount = all
    ? totalCount == null
      ? null
      : Math.max(0, totalCount - ids.length)
    : ids.length;
  const hasSelection = all ? selectedCount !== 0 : ids.length > 0;
  const allSelected = all
    ? ids.length === 0
    : totalCount != null && totalCount > 0 && ids.length === totalCount;
  const selectionLabel =
    selectedCount == null
      ? t("Databases.Selection.All")
      : t("Databases.Selection.Count", { n: formatNumber(selectedCount) });
  const selectAll = () => setSelection({ key, all: true, ids: [] });
  const clearSelection = () => setSelection({ key, all: false, ids: [] });
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{
    file: string;
    ids: number[];
    action: "copy" | "delete";
  } | null>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const [copyMode, setCopyMode] = useState("existing");
  const { data: databases } = useSWR(file ? "databases" : null, getDatabases);
  const { mutate } = useSWRConfig();
  const name = (path: string) => {
    const db = databases?.find((db) => db.file === path);
    return (db?.type === "success" && db.title) || path.split(/[\\/]/).pop() || path;
  };
  const copyDestinations = (databases ?? [])
    .filter((db) => db.type === "success" && db.file !== (pending?.file ?? file))
    .map((db) => ({ value: db.file, label: name(db.file) }));
  const selectedDestination = copyDestinations.some((db) => db.value === destination)
    ? destination
    : null;
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      notifications.show({
        color: "red",
        title: t("Databases.Selection.Failed"),
        message: translateError(error),
      });
    } finally {
      setBusy(false);
    }
  };
  const allIds = () =>
    invoke<number[]>("collection_ids", { file, query: normalizeGameQuery(query) });
  const affected = async () => {
    if (all) return (await allIds()).filter((id) => !idSet.has(id));
    return ids;
  };
  const refresh = async () => {
    await mutate(
      (cacheKey) =>
        cacheKey === "databases" ||
        (Array.isArray(cacheKey) &&
          [
            "games",
            "position-games",
            "tournament-games",
            "players",
            "tournaments",
            "player-game-info",
          ].includes(cacheKey[0])),
      undefined,
      {
        revalidate: true,
      },
    );
  };
  const copy = async (path: string, create: boolean) => {
    if (!pending) return;
    const count = await invoke<number>("copy_collection", {
      file: pending.file,
      ids: pending.ids,
      destination: path,
      create,
    });
    setPending(null);
    await refresh();
    notifications.show({
      message: t("Databases.Selection.Copied", {
        n: formatNumber(count),
        name: name(path),
      }),
    });
  };
  return {
    selectAll,
    selectedCount,
    selectionProps: file
      ? {
          selectedRecords: games.filter((game) => (all ? !idSet.has(game.id) : idSet.has(game.id))),
          allRecordsSelectionCheckboxProps: {
            checked: allSelected,
            indeterminate: hasSelection && !allSelected,
            disabled: busy || loading || (!hasSelection && games.length === 0),
            "aria-label": t("Databases.Selection.SelectAll"),
            onChange: (event: ChangeEvent<HTMLInputElement>) => {
              if (event.currentTarget.checked) selectAll();
              else clearSelection();
            },
          },
          onSelectedRecordsChange: (records: NormalizedGame[]) => {
            const pageIds = new Set(games.map((game) => game.id));
            const selectedIds = new Set(records.map((game) => game.id));
            setSelection({
              key,
              all,
              ids: [
                ...ids.filter((id) => !pageIds.has(id)),
                ...(all
                  ? games.filter((game) => !selectedIds.has(game.id)).map((game) => game.id)
                  : records.map((game) => game.id)),
              ],
            });
          },
          isRecordSelectable: () => !busy && !loading,
        }
      : {},
    toolbar: file ? (
      <>
        {hasSelection && (
          <Group gap="xs" py={4} justify="flex-end" wrap="nowrap">
            {hasSelection && (
              <Group gap={4} wrap="nowrap" mr="auto">
                <Text size="xs" c="dimmed" aria-live="polite">
                  {selectionLabel}
                </Text>
                <Tooltip label={t("Databases.Selection.Clear")}>
                  <ActionIcon
                    size="sm"
                    variant="subtle"
                    color="gray"
                    aria-label={t("Databases.Selection.Clear")}
                    disabled={busy}
                    onClick={clearSelection}
                  >
                    <IconX size={14} />
                  </ActionIcon>
                </Tooltip>
              </Group>
            )}
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  color="gray"
                  loading={busy}
                  rightSection={<IconChevronDown size={14} />}
                >
                  {t("Databases.Selection.Actions")}
                </Button>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>{selectionLabel}</Menu.Label>
                <Menu.Item
                  leftSection={<IconDownload size={16} />}
                  disabled={busy || loading || !games.length}
                  onClick={() =>
                    void run(async () => {
                      const selected = await affected();
                      const path = await save({ filters: [{ name: "PGN", extensions: ["pgn"] }] });
                      if (path) {
                        await invoke("export_collection", {
                          file,
                          ids: selected,
                          destination: path,
                        });
                        notifications.show({
                          message: t("Databases.Selection.Exported", {
                            n: formatNumber(selected.length),
                          }),
                        });
                      }
                    })
                  }
                >
                  {t("Databases.Settings.ExportPGN")}
                </Menu.Item>
                <Menu.Item
                  leftSection={<IconCopy size={16} />}
                  disabled={busy || loading || !games.length}
                  onClick={() =>
                    void run(async () =>
                      setPending({ file, ids: await affected(), action: "copy" }),
                    )
                  }
                >
                  {t("Databases.Selection.CopyTo")}
                </Menu.Item>
                {hasSelection && (
                  <>
                    <Menu.Divider />
                    <Menu.Item
                      leftSection={<IconTrash size={16} />}
                      color="red"
                      disabled={busy || loading}
                      onClick={() =>
                        void run(async () =>
                          setPending({ file, ids: await affected(), action: "delete" }),
                        )
                      }
                    >
                      {t("Databases.Selection.Delete")}
                    </Menu.Item>
                  </>
                )}
              </Menu.Dropdown>
            </Menu>
          </Group>
        )}
        <Modal
          opened={pending?.action === "delete"}
          onClose={() => !busy && setPending(null)}
          title={t("Databases.Selection.DeleteTitle")}
          closeOnClickOutside={!busy}
          closeOnEscape={!busy}
        >
          <Stack>
            <Text>
              {t("Databases.Selection.DeleteMessage", {
                n: formatNumber(pending?.ids.length ?? 0),
                name: name(pending?.file || file),
              })}{" "}
              {t("Common.CannotUndo")}
            </Text>
            <Text size="xs" c="dimmed">
              {pending?.file}
            </Text>
            <Button
              color="red"
              loading={busy}
              onClick={() =>
                void run(async () => {
                  if (!pending) return;
                  await invoke("delete_collection", { file: pending.file, ids: pending.ids });
                  setPending(null);
                  clearSelection();
                  onDeleted?.();
                  await refresh();
                })
              }
            >
              {t("Databases.Selection.DeleteTitle")} ({formatNumber(pending?.ids.length ?? 0)})
            </Button>
          </Stack>
        </Modal>
        <Modal
          opened={pending?.action === "copy"}
          onClose={() => !busy && setPending(null)}
          title={t("Databases.Selection.CopyTitle")}
          closeOnClickOutside={!busy}
          closeOnEscape={!busy}
        >
          <Stack>
            <Text size="sm" c="dimmed">
              {t("Databases.Selection.CopyMessage", {
                n: formatNumber(pending?.ids.length ?? 0),
              })}
            </Text>
            <SegmentedControl
              aria-label={t("Databases.Selection.Destination")}
              fullWidth
              value={copyMode}
              onChange={setCopyMode}
              disabled={busy}
              data={[
                { label: t("Databases.Selection.Existing"), value: "existing" },
                { label: t("Databases.Selection.New"), value: "new" },
              ]}
            />
            {copyMode === "existing" ? (
              copyDestinations.length > 0 ? (
                <Select
                  label={t("Databases.Selection.Destination")}
                  placeholder={t("Home.DatabaseViewer.PickDatabase")}
                  value={selectedDestination}
                  onChange={setDestination}
                  data={copyDestinations}
                  searchable
                  nothingFoundMessage={t("Databases.Selection.NoneFound")}
                  disabled={busy}
                />
              ) : (
                <Text size="sm" c="dimmed">
                  {t("Databases.Selection.NoOther")}
                </Text>
              )
            ) : (
              <Text size="sm" c="dimmed">
                {t("Databases.Selection.NewHint")}
              </Text>
            )}
            <Group justify="flex-end" mt="sm">
              <Button variant="default" disabled={busy} onClick={() => setPending(null)}>
                {t("Common.Cancel")}
              </Button>
              <Button
                disabled={copyMode === "existing" && !selectedDestination}
                loading={busy}
                leftSection={<IconCopy size={16} />}
                onClick={() =>
                  void run(async () => {
                    if (copyMode === "existing") {
                      if (selectedDestination) await copy(selectedDestination, false);
                    } else {
                      const path = await save({
                        defaultPath: `${await getDatabasesDir()}/collection.duckdb`,
                        filters: [{ name: t("Board.Tabs.Database"), extensions: ["duckdb"] }],
                      });
                      if (path) await copy(path, true);
                    }
                  })
                }
              >
                {t("Databases.Selection.CopyTitle")}
              </Button>
            </Group>
          </Stack>
        </Modal>
      </>
    ) : null,
  };
}
