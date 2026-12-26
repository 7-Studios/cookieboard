import { useAtomValue } from "jotai";
import useSWR from "swr";
import { commands } from "@/bindings";
import { sessionsAtom } from "@/state/atoms";
import { getDatabases } from "@/utils/db";
import type { Session } from "@/utils/session";
import { unwrap } from "@/utils/unwrap";

export function getSessionUsername(session: Session): string {
    const username = session.lichess?.account.username || session.chessCom?.username;
    if (username === undefined) {
        throw new Error("Session does not have a username");
    }
    return username;
}

export const sessionOwner = (session: Session) => session.player || getSessionUsername(session);

/** The downloaded games of every account, or of `owner`'s accounts only. */
export function useAccountGames(owner?: string, enabled = true, localProfiles = false) {
    const sessions = useAtomValue(sessionsAtom);
    const {
        data: databases,
        error: dbError,
        mutate,
    } = useSWR(enabled ? "databases" : null, getDatabases);
    const sources = (enabled ? sessions : [])
        .filter((s) => owner === undefined || sessionOwner(s) === owner)
        .flatMap((session) => {
            const player = getSessionUsername(session);
            const site = session.chessCom ? "Chess.com" : "Lichess";
            const filename = player + (session.chessCom ? "_chesscom.duckdb" : "_lichess.duckdb");
            const db = databases?.find((d) => d.filename.toLowerCase() === filename.toLowerCase());
            return db?.type === "success"
                ? [{ file: db.file, player, site, count: db.game_count }]
                : [];
        });
    // The dev webview has separate session storage but shares the local game files.
    if (
        import.meta.env.DEV &&
        localProfiles &&
        enabled &&
        owner === undefined &&
        !sessions.length
    ) {
        for (const db of databases ?? []) {
            if (db.type !== "success") continue;
            const match = /^(.+)_(chesscom|lichess)\.duckdb$/i.exec(db.filename);
            if (!match) continue;
            sources.push({
                file: db.file,
                player: match[1],
                site: match[2].toLowerCase() === "chesscom" ? "Chess.com" : "Lichess",
                count: db.game_count,
            });
        }
        sources.sort((a, b) => b.count - a.count);
    }
    const {
        data,
        isLoading,
        error,
        mutate: refreshStats,
    } = useSWR(
        enabled && databases ? ["accountStats", sources] : null,
        () =>
            Promise.all(
                sources.map(async (source) => {
                    const info = unwrap(
                        await commands.getPlayersGameInfo(source.file, source.player, true),
                    );
                    return { ...source, games: info.site_stats_data.flatMap((g) => g.data) };
                }),
            ),
        { revalidateOnFocus: false },
    );
    return {
        databases,
        data,
        isLoading: isLoading || (!databases && !dbError),
        error: error || dbError,
        refreshStats,
        mutate,
    };
}
