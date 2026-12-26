import { Button, CloseButton, Loader, Modal, ScrollArea, Text } from "@mantine/core";
import {
  IconInfoCircle,
  IconPlus,
  IconRefresh,
  IconSparkles,
  IconTool,
  IconTrash,
  type Icon,
} from "@tabler/icons-react";
import { getVersion } from "@tauri-apps/api/app";
import { atom, useAtom, useSetAtom } from "jotai";
import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { notesFor, notesSections } from "@/utils/releaseNotes";
import { fetchNotes, notesOnLaunch, SEEN_KEY } from "@/utils/whatsNew";
import css from "./WhatsNew.module.css";

/** Color and icon of each changelog group (Keep a Changelog names). */
const TONES: Record<string, { color: string; icon: Icon }> = {
  added: { color: "var(--cb-success)", icon: IconPlus },
  changed: { color: "var(--cb-caramel)", icon: IconRefresh },
  fixed: { color: "var(--cb-warning)", icon: IconTool },
  removed: { color: "var(--cb-error)", icon: IconTrash },
  other: { color: "var(--cb-text-secondary)", icon: IconInfoCircle },
};

/** The same groups in the Portuguese part of the notes. */
const PORTUGUESE_GROUPS: Record<string, string> = {
  adicionado: "added",
  alterado: "changed",
  corrigido: "fixed",
  removido: "removed",
};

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
  const { t, i18n } = useTranslation();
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
  const sections = state.notes ? notesSections(notesFor(state.notes, i18n.language)) : [];
  const groupNames: Record<string, string> = {
    added: t("WhatsNew.Group.Added"),
    changed: t("WhatsNew.Group.Changed"),
    fixed: t("WhatsNew.Group.Fixed"),
    removed: t("WhatsNew.Group.Removed"),
  };
  return (
    <Modal
      opened
      centered
      size={640}
      radius="lg"
      padding={0}
      withCloseButton={false}
      onClose={close}
      aria-label={t("WhatsNew.Title", { version: state.version })}
    >
      <header className={css.header}>
        <div className={css.emblem}>
          <IconSparkles size={26} />
        </div>
        <div className={css.heading}>
          <span className={css.eyebrow}>{t("WhatsNew.Menu")}</span>
          <h2>
            CookieBoard <span className={css.version}>{state.version}</span>
          </h2>
          <p>{t("WhatsNew.Sub")}</p>
        </div>
        <CloseButton className={css.close} onClick={close} aria-label={t("Common.Close")} />
      </header>
      <ScrollArea.Autosize mah="58vh" type="auto">
        <div className={css.body}>
          {state.loading ? (
            <Loader size="sm" mx="auto" />
          ) : sections.length ? (
            sections.map((section, i) => {
              const title = section.title.toLowerCase();
              const group = PORTUGUESE_GROUPS[title] ?? title;
              const tone = TONES[group] ?? TONES.other;
              const Glyph = tone.icon;
              return (
                <section
                  key={i}
                  className={css.section}
                  style={{ "--tone": tone.color } as React.CSSProperties}
                >
                  {section.title && (
                    <div className={css.sectionTitle}>
                      <span className={css.sectionIcon}>
                        <Glyph size={16} />
                      </span>
                      <b>{groupNames[group] ?? section.title}</b>
                      <span className={css.count}>{section.items.length}</span>
                    </div>
                  )}
                  <ul className={css.items}>
                    {section.items.map((item, j) => (
                      <li key={j}>
                        <Markdown
                          remarkPlugins={[remarkGfm]}
                          components={{ p: ({ children }) => <>{children}</> }}
                        >
                          {item}
                        </Markdown>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })
          ) : (
            <Text size="sm" c="dimmed">
              {t("WhatsNew.Empty")}
            </Text>
          )}
        </div>
      </ScrollArea.Autosize>
      <footer className={css.footer}>
        <small>{t("WhatsNew.Again")}</small>
        <Button radius="xl" size="md" onClick={close}>
          {t("WhatsNew.GotIt")}
        </Button>
      </footer>
    </Modal>
  );
}
