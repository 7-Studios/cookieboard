import { getChessComAccount } from "@/utils/chess.com/api";
import { getLichessAccount } from "@/utils/lichess/api";
import type { Session } from "@/utils/session";

const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

/**
 * Fetches the ratings and record of one account again (what the Accounts card
 * shows) and returns the update for the sessions list, or null when the site
 * could not be reached.
 */
export async function refreshAccountStats(
    type: "lichess" | "chesscom",
    title: string,
    token?: string,
): Promise<((sessions: Session[]) => Session[]) | null> {
    if (type === "chesscom") {
        const stats = await getChessComAccount(title);
        if (!stats) return null;
        return (sessions) =>
            sessions.map((s) =>
                same(s.chessCom?.username, title)
                    ? {
                          ...s,
                          chessCom: { username: s.chessCom!.username, stats },
                          updatedAt: Date.now(),
                      }
                    : s,
            );
    }
    const account = await getLichessAccount({ token, username: title });
    if (!account) return null;
    return (sessions) =>
        sessions.map((s) =>
            s.lichess && same(s.lichess.account.username, title)
                ? { ...s, lichess: { ...s.lichess, account }, updatedAt: Date.now() }
                : s,
        );
}
