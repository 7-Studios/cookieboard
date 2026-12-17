import { notifications } from "@mantine/notifications";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { atom, useAtom } from "jotai";
import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { savePendingNotes } from "@/utils/whatsNew";

const CHECK_INTERVAL_MS = 30 * 60 * 1000;

const availableUpdateAtom = atom<Update | null>(null);
// 0–1 while downloading, null when idle.
const updateProgressAtom = atom<number | null>(null);

/**
 * Looks for a new CookieBoard release on startup and every 30 minutes. Errors
 * (offline, GitHub down, dev builds) are ignored: the button just stays hidden.
 */
export function useAppUpdate() {
    const { t } = useTranslation();
    const [update, setUpdate] = useAtom(availableUpdateAtom);
    const [progress, setProgress] = useAtom(updateProgressAtom);

    useEffect(() => {
        let cancelled = false;
        const run = () => {
            check()
                .then((found) => {
                    if (!cancelled && found) setUpdate(found);
                })
                .catch(() => {});
        };
        run();
        const id = setInterval(run, CHECK_INTERVAL_MS);
        return () => {
            cancelled = true;
            clearInterval(id);
        };
    }, [setUpdate]);

    const install = useCallback(async () => {
        if (!update || progress !== null) return;
        setProgress(0);
        // Shown after the restart, without waiting for GitHub.
        savePendingNotes(update.version, update.body);
        let total = 0;
        let received = 0;
        try {
            await update.downloadAndInstall((event) => {
                if (event.event === "Started") {
                    total = event.data.contentLength ?? 0;
                } else if (event.event === "Progress") {
                    received += event.data.chunkLength;
                    if (total > 0) setProgress(Math.min(received / total, 1));
                } else {
                    setProgress(1);
                }
            });
            await relaunch();
        } catch (e) {
            setProgress(null);
            notifications.show({
                title: t("SideBar.UpdateFailed"),
                message: String(e),
                color: "red",
            });
        }
    }, [update, progress, setProgress, t]);

    return { update, progress, install };
}
