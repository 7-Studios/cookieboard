import type { AnalysisGame, ReportFile, ReportScore } from "@/bindings";
import { gameKey, KEEP_RECENT } from "./retention";

/** Default number of each account's most recent games that coverage and the queue include. */
export const ANALYSIS_WINDOW = KEEP_RECENT;

export interface AccountGames {
    key: string;
    games: AnalysisGame[]; // newest first
    favorites: ReadonlySet<string>;
}

export function analysisPlan(
    accounts: AccountGames[],
    index: Map<string, ReportScore>,
    files: ReportFile[],
    keep: number | null,
    windowSize: number | null = ANALYSIS_WINDOW,
) {
    if (windowSize !== null && (!Number.isSafeInteger(windowSize) || windowSize < 0))
        throw new Error("Invalid analysis window");
    const limit = windowSize ?? Infinity;
    if (keep !== null && (!Number.isSafeInteger(keep) || keep < 0))
        throw new Error("Invalid report limit");
    const full = new Set(
        files
            .filter(
                (f) =>
                    f.bytes > 0 && f.name.replace(/\.json(\.gz)?$/, "") === index.get(f.hash)?.id,
            )
            .map((f) => f.hash),
    );
    const automatic = new Set(
        files.filter((f) => /^automatic\.json(\.gz)?$/.test(f.name)).map((f) => f.hash),
    );
    const protectedHashes = new Set<string>();
    const tasks = new Map<string, { game: AnalysisGame; date: string }>();
    const stored = new Set<string>();
    const owners = new Map<string, string[]>(); // accounts whose window holds the game
    const coverage: Record<string, { done: number; total: number }> = {};
    for (const { key, games, favorites } of accounts) {
        coverage[key] = { done: 0, total: Math.min(games.length, limit) };
        games.forEach((game, i) => {
            const hash = game.hash;
            const favorite = favorites.has(gameKey(game));
            const recent = keep === null || i < keep;
            if (recent || favorite) protectedHashes.add(hash);
            stored.add(hash);
            // Older games fall out of the window: not counted and never queued.
            if (i >= limit) return;
            const list = owners.get(hash);
            if (list) list.push(key);
            else owners.set(hash, [key]);
            const score = index.get(hash);
            if (score) coverage[key].done++;
            // Restore the full report when an archived game becomes a favorite or the window grows.
            if (score && (full.has(hash) || (!favorite && !recent))) return;
            const date = (game.date ?? "") + (game.time ?? "");
            const previous = tasks.get(hash);
            if (!previous || date > previous.date) tasks.set(hash, { game, date });
        });
    }
    const prune = [...automatic].filter(
        (hash) => stored.has(hash) && index.has(hash) && !protectedHashes.has(hash),
    );
    // Always newest first, so a game that was just played is analyzed next.
    const queue = [...tasks.values()]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((t) => t.game);
    return { coverage, owners, queue, prune, protectedHashes };
}
