import { useNavigate } from "@tanstack/react-router";
import { useSetAtom } from "jotai";
import type { NormalizedGame } from "@/bindings";
import { activeTabAtom, tabsAtom } from "@/state/atoms";
import { query_games } from "@/utils/db";
import { createTab } from "@/utils/tabs";
import type { Game } from "./stats";

/** The stored game behind a stats row: same day, same time and same opponent. */
export function matchGame(game: Game, candidates: NormalizedGame[]) {
    const opponent = game.opponent.toLowerCase();
    const sameOpponent = candidates.filter(
        (g) => (game.is_player_white ? g.black : g.white).toLowerCase() === opponent,
    );
    return (
        sameOpponent.find((g) => game.utc_time && g.time === game.utc_time) ??
        (sameOpponent.length === 1 ? sameOpponent[0] : null)
    );
}

export async function findAccountGame(game: Game) {
    if (!game.date) return null;
    const day = game.date.replaceAll("-", ".");
    const { data } = await query_games(game.file, {
        start_date: day,
        end_date: day,
        options: { skipCount: true, page: 1, pageSize: 500, sort: "date", direction: "asc" },
    });
    return matchGame(game, data);
}

/** Opens an account game in a new analysis tab, at the position after `ply` half-moves. */
export function useOpenAccountGame() {
    const setTabs = useSetAtom(tabsAtom);
    const setActiveTab = useSetAtom(activeTabAtom);
    const navigate = useNavigate();
    return async (game: Game, ply: number) => {
        const found = await findAccountGame(game);
        if (!found) return false;
        await createTab({
            tab: { name: `${found.white} - ${found.black}`, type: "analysis" },
            setTabs,
            setActiveTab,
            pgn: found.moves,
            headers: found,
            gameOrigin: { kind: "database", database: game.file, gameId: found.id },
            position: Array.from({ length: ply }, () => 0),
        });
        void navigate({ to: "/" });
        return true;
    };
}
