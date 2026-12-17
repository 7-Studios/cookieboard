import type { AnalysisGame, ReportFile, ReportScore } from "@/bindings";
import { gameKey } from "./retention";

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
) {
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
    const tasks = new Map<string, { game: AnalysisGame; priority: number; date: string }>();
    const owners = new Map<string, string[]>();
    const coverage: Record<string, { done: number; total: number }> = {};
    for (const { key, games, favorites } of accounts) {
        coverage[key] = { done: 0, total: games.length };
        const firstReviewed = games.findIndex((g) => index.has(g.hash));
        games.forEach((game, i) => {
            const hash = game.hash;
            const favorite = favorites.has(gameKey(game));
            const recent = keep === null || i < keep;
            if (recent || favorite) protectedHashes.add(hash);
            const score = index.get(hash);
            if (score) coverage[key].done++;
            const list = owners.get(hash);
            if (list) list.push(key);
            else owners.set(hash, [key]);
            // Restore the full report when an archived game becomes a favorite or the window grows.
            if (score && (full.has(hash) || (!favorite && !recent))) return;
            const priority = i < Math.max(1, firstReviewed) ? 0 : favorite ? 1 : 2;
            const date = (game.date ?? "") + (game.time ?? "");
            const previous = tasks.get(hash);
            if (
                !previous ||
                priority < previous.priority ||
                (priority === previous.priority && date > previous.date)
            )
                tasks.set(hash, { game, priority, date });
        });
    }
    const prune = [...automatic].filter(
        (hash) => owners.has(hash) && index.has(hash) && !protectedHashes.has(hash),
    );
    const queue = [...tasks.values()]
        .sort((a, b) => a.priority - b.priority || b.date.localeCompare(a.date))
        .map((t) => t.game);
    return { coverage, owners, queue, prune, protectedHashes };
}
