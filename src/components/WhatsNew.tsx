import { Loader, Modal, ScrollArea, Text, Typography } from "@mantine/core";
import { getVersion } from "@tauri-apps/api/app";
import { atom, useAtom, useSetAtom } from "jotai";
import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { fetchNotes, notesOnLaunch, SEEN_KEY } from "@/utils/whatsNew";

/** Open state: null closed, notes null while loading or when there are none. */
export const whatsNewAtom = atom<{
  version: string;
  notes: string | null;
  loading: boolean;
} | null>(null);

/** Opens the notes of the running version (Help menu). */
export function useShowWhatsNew() {
  const set = useSetAtom(whatsNewAtom);
  return useCallback(async () => {
    const version = await getVersion();
    set({ version, notes: null, loading: true });
    const notes = await fetchNotes(version);
    set({ version, notes: notes === "missing" ? null : notes, loading: false });
  }, [set]);
}

export function WhatsNew() {
  const { t } = useTranslation();
  const [state, set] = useAtom(whatsNewAtom);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const version = await getVersion();
      const notes = await notesOnLaunch(version);
      if (!cancelled && notes) set({ version, notes, loading: false });
    })();
    return () => {
      cancelled = true;
    };
  }, [set]);

  if (!state) return null;
  const close = () => {
    localStorage.setItem(SEEN_KEY, state.version);
    set(null);
  };
  return (
    <Modal
      opened
      centered
      size="lg"
      onClose={close}
      title={<b>{t("WhatsNew.Title", { version: state.version })}</b>}
    >
      {state.loading ? (
        <Loader size="sm" />
      ) : state.notes ? (
        <ScrollArea.Autosize mah="65vh">
          <Typography>
            <Markdown remarkPlugins={[remarkGfm]}>{state.notes}</Markdown>
          </Typography>
        </ScrollArea.Autosize>
      ) : (
        <Text size="sm" c="dimmed">
          {t("WhatsNew.Empty")}
        </Text>
      )}
    </Modal>
  );
}
