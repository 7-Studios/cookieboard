import type { StatsData } from "@/bindings";
import { getTimeControl } from "@/utils/timeControl";

export interface AccountSource {
    file: string;
    site: string;
    player: string;
    games: StatsData[];
}

export function accountGames(sources: AccountSource[]) {
    return sources
        .flatMap(({ site, player, file, games }) =>
            games.map((game) => {
                const date = game.date.replaceAll(".", "-");
                // A missing clock has no hourly bucket. Keep date-only records on their calendar day.
                const at = Date.parse(
                    date + (game.utc_time ? "T" + game.utc_time + "Z" : "T12:00:00"),
                );
                const speed = /^(\d+(\+\d+)?|1\/\d+|-)$/.test(game.time_control)
                    ? getTimeControl(site, game.time_control)
                    : "unknown";
                return { ...game, at, speed, site, player, file };
            }),
        )
        .sort((a, b) => (a.at || 0) - (b.at || 0));
}
export type Game = ReturnType<typeof accountGames>[number];

/** Apply the limit to the merged chronological list, after all other filters. */
export function recentGames(games: Game[], side: string, limit: number | null) {
    const matching =
        side === "all" ? games : games.filter((g) => g.is_player_white === (side === "white"));
    if (limit === null) return matching;
    return limit > 0 ? matching.slice(-limit) : [];
}

export function record(games: StatsData[]) {
    let won = 0,
        draw = 0;
    for (const g of games) {
        if (g.result === "Won") won++;
        if (g.result === "Drawn") draw++;
    }
    const total = games.length;
    return { total, won, draw, lost: total - won - draw, rate: total ? won / total : 0 };
}

export function groups(games: Game[], key: (g: Game) => string) {
    const map = new Map<string, Game[]>();
    for (const g of games) {
        const k = key(g);
        const list = map.get(k);
        if (list) list.push(g);
        else map.set(k, [g]);
    }
    return Array.from(map, ([name, games]) => ({ name, games, ...record(games) })).sort(
        (a, b) => b.total - a.total || a.name.localeCompare(b.name),
    );
}

// Estimate performance from opponents and score. Half a win and half a loss
// keep unbeaten and winless samples finite. Never combine different pools.
export function performanceRating(games: StatsData[]) {
    const rated = games.filter((g) => g.opponent_elo && g.opponent_elo > 0 && g.player_elo > 0);
    if (rated.length < 5) return null;
    const { won, draw, total } = record(rated);
    const score = (won + draw / 2 + 0.5) / (total + 1);
    const avg = rated.reduce((sum, g) => sum + g.opponent_elo!, 0) / total;
    return Math.round(avg + 400 * Math.log10(score / (1 - score)));
}

export function ratingHistory(games: Game[]) {
    const history = games
        .filter((g) => g.player_elo > 0 && Number.isFinite(g.at))
        .map((g) => ({ at: g.at, rating: g.player_elo }));
    const recent = history.slice(-20);
    const center = (recent.length - 1) / 2;
    const slope =
        recent.length < 5
            ? null
            : Math.round(
                  (10 * recent.reduce((sum, p, i) => sum + (i - center) * p.rating, 0)) /
                      recent.reduce((sum, _, i) => sum + (i - center) ** 2, 0),
              );
    const last = history.at(-1)?.rating;
    const peak = history.reduce((max, p) => Math.max(max, p.rating), 0);
    return {
        history,
        last,
        peak,
        slope,
        sample: recent.length,
        delta: history.length > 1 ? last! - history[0].rating : null,
    };
}

export function activity(games: Game[]) {
    const bins = Array.from({ length: 24 }, () => [] as Game[]);
    const cells = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => [] as Game[]));
    const months = new Map<string, number>();
    for (const g of games) {
        if (!Number.isFinite(g.at)) continue;
        const date = new Date(g.at);
        const month = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
        months.set(month, (months.get(month) ?? 0) + 1);
        if (!g.utc_time) continue;
        const hour = date.getHours();
        bins[hour].push(g);
        cells[(date.getDay() + 6) % 7][hour].push(g);
    }
    const hours = bins.map((games, hour) => ({ hour, ...record(games) }));
    const active = hours.filter((h) => h.total).sort((a, b) => b.total - a.total);
    const ranked = active.filter((h) => h.total >= 5).sort((a, b) => b.rate - a.rate);
    return {
        hours,
        active,
        ranked,
        cells: cells.map((row) => row.map(record)),
        months: Array.from(months, ([month, total]) => ({ month, total })),
    };
}

export const percent = (n: number) => Number((n * 100).toFixed(1)) + "%";

// Extrapolate the observed per-game drift from the latest 50 ratings in one pool.
// The band includes both future fluctuations and uncertainty in the estimated drift.
export function ratingForecast(history: ReadonlyArray<{ rating: number }>) {
    const sample = history.slice(-50);
    if (sample.length < 50) return null;
    const changes = sample.slice(1).map((p, i) => p.rating - sample[i].rating);
    const n = changes.length;
    // The least-squares slope of the ratings is a weighted sum of successive
    // changes. Unlike a simple mean of changes it uses the interior ratings too.
    const weights = changes.map((_, i) => (6 * (i + 1) * (n - i)) / (n * (n + 1) * (n + 2)));
    const drift = changes.reduce((sum, d, i) => sum + d * weights[i], 0);
    const slopeFactor = weights.reduce((sum, w) => sum + w * w, 0);
    const mean = changes.reduce((sum, d) => sum + d, 0) / n;
    const variance = changes.reduce((s, d) => s + (d - mean) ** 2, 0) / (n - 1);
    const last = sample[sample.length - 1].rating;
    return [10, 20, 30].map((horizon) => {
        const expected = last + drift * horizon;
        const spread = Math.sqrt(variance * horizon * (1 + horizon * slopeFactor));
        const round = (x: number) => Math.max(0, Math.round(x));
        return {
            horizon,
            rating: round(expected),
            change: round(expected) - last,
            low: round(expected - spread),
            high: round(expected + spread),
        };
    });
}

/**
 * The rating at the end of each of the last `days` local days, for one pool.
 * Days without games keep the rating before them; days before the first game are null.
 */
export function ratingDays(games: Game[], now: number, days = 14) {
    const { history, last } = ratingHistory(games);
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - days + 1);
    let i = history.findIndex((h) => h.at >= start.getTime());
    if (i < 0) i = history.length;
    let rating = history[i - 1]?.rating ?? null;
    const before = rating ?? history[i]?.rating ?? null;
    const played = history.length - i;
    const peak = Math.max(before ?? 0, ...history.slice(i).map((h) => h.rating));
    const points = Array.from({ length: days }, () => {
        const at = start.getTime();
        start.setDate(start.getDate() + 1);
        const from = i;
        while (i < history.length && history[i].at < start.getTime()) rating = history[i++].rating;
        return { at, rating, games: i - from };
    });
    const change = last === undefined || before === null ? null : last - before;
    return { points, last, peak, change, played };
}
