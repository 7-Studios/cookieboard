import { getChesscomGame } from "./chess.com/api";
import { getLichessGame } from "./lichess/api";
import i18n from "i18next";

export async function getGameFromUrl(url: string): Promise<string> {
    if (url.includes("chess.com")) {
        const res = await getChesscomGame(url);
        if (res === null) {
            throw new Error(i18n.t("Import.Failed.ChessCom"));
        }
        return res;
    } else if (url.includes("lichess.org")) {
        const excludedPathParts = ["game", "export", "white", "black"];
        const gameId = new URL(url).pathname
            .split("/")
            .find((x) => x && !excludedPathParts.includes(x));
        if (!gameId) {
            throw new Error(i18n.t("Import.Failed.Lichess"));
        }
        return await getLichessGame(gameId);
    } else {
        throw new Error(i18n.t("Import.Failed.Unsupported", { url }));
    }
}
