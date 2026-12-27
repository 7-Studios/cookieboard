import useSWR from "swr";
import { commands, type PositionHistory, type Tally } from "@/bindings";
import { checked } from "@/utils/reports/archive";

export const tallyGames = (t: Tally) => t.wins + t.draws + t.losses;
/** Points won, from the point of view of the profile's player: a draw is half a win. */
export const tallyScore = (t: Tally) => (t.wins + t.draws / 2) / Math.max(1, tallyGames(t));

/** Games that say as much as the prior in `usualShare`. */
const PRIOR = 4;

/**
 * How often a move is played, pulled towards an even choice between the known moves (and one
 * unknown) when there are few games: 2 of 2 is not "always".
 */
export function usualShare(history: PositionHistory, games: number) {
    const played = history.moves.reduce((sum, m) => sum + tallyGames(m.tally), 0);
    return (games + PRIOR / (history.moves.length + 1)) / (played + PRIOR);
}

/** What happened in this position in the games of a profile. */
export function usePositionHistory(memory: string | null | undefined, fen: string, white: boolean) {
    const { data, isLoading } = useSWR(
        memory ? ["positionHistory", memory, fen, white] : null,
        async ([, memory, fen, white]) =>
            checked(
                await commands.positionHistory(memory as string, fen as string, white as boolean),
            ),
        { revalidateOnFocus: false, revalidateIfStale: false, keepPreviousData: false },
    );
    return { history: data ?? null, loading: isLoading };
}
