import { notifications } from "@mantine/notifications";
import { error } from "@tauri-apps/plugin-log";
import i18n from "i18next";
import { parsePGN } from "./chess";
import { openFile } from "./files";
import { getGameFromUrl } from "./import";
import { createTab, type Tab } from "./tabs";
import { getGameName } from "./treeReducer";

export async function openCommandLineFile(
    file: string,
    setTabs: React.Dispatch<React.SetStateAction<Tab[]>>,
    setActiveTab: React.Dispatch<React.SetStateAction<string | null>>,
    navigateToBoard: () => Promise<unknown>,
) {
    if (/^(cookieboard|encroissant):/i.test(file)) return;
    try {
        await openFile(file, setTabs, setActiveTab);
        await navigateToBoard();
    } catch (e) {
        error(`Failed to open command-line file: ${file} - ${e}`);
        notifications.show({
            title: i18n.t("Launch.OpenFailed"),
            message: e instanceof Error ? e.message : String(e),
            color: "red",
        });
    }
}

export const handleDeepLink = async (
    urlStr: string,
    setTabs: React.Dispatch<React.SetStateAction<Tab[]>>,
    setActiveTab: React.Dispatch<React.SetStateAction<string | null>>,
    navigateToBoard: () => Promise<unknown>,
) => {
    let notificationShown = false;
    try {
        const url = new URL(urlStr);
        if (url.protocol !== "cookieboard:" && url.protocol !== "encroissant:") return;

        if (url.host === "import") {
            const gameUrl = url.searchParams.get("url");
            if (!gameUrl) {
                throw new Error(i18n.t("Launch.NoUrl"));
            }

            notifications.show({
                title: i18n.t("Launch.Importing"),
                message: gameUrl,
                loading: true,
                autoClose: false,
                id: "importing-game-link",
            });
            notificationShown = true;

            const pgn = await getGameFromUrl(gameUrl);
            if (!pgn) {
                throw new Error(i18n.t("Launch.NoPgn"));
            }

            const tree = await parsePGN(pgn);
            const name = getGameName(tree.headers);

            await createTab({
                tab: {
                    name,
                    type: "analysis",
                },
                setTabs,
                setActiveTab,
                pgn,
            });

            await navigateToBoard();

            notifications.update({
                id: "importing-game-link",
                title: i18n.t("Launch.Imported"),
                message: name,
                color: "green",
                autoClose: 3000,
                loading: false,
            });
        }
    } catch (e) {
        error(`Failed to handle deep link URL: ${urlStr} - ${e}`);
        const errorMessage = e instanceof Error ? e.message : String(e);
        if (notificationShown) {
            notifications.update({
                id: "importing-game-link",
                title: i18n.t("Launch.ImportFailed"),
                message: errorMessage,
                color: "red",
                autoClose: 5000,
                loading: false,
            });
        } else {
            notifications.show({
                title: i18n.t("Launch.ImportFailed"),
                message: errorMessage,
                color: "red",
            });
        }
    }
};
