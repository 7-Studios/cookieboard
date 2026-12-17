import type { ErrorMove } from "@/bindings";
import { THEMES, type Theme } from "@/utils/reports/themes";
import type { Accuracy } from "./accuracy";
import { mean } from "./tilt";
import { record, type Game } from "./stats";

export const PHASES = ["opening", "middlegame", "endgame"] as const;
export type Phase = (typeof PHASES)[number];
export type Severity = "high" | "medium";
/**
 * Why an error counts as tilt: a rushed error right after the player's own
 * blunder, or the game's context ("flagged": probable tilt or marked by hand;
 * "possible": possible tilt; "streak": a quick restart after two losses).
 */
export type TiltReason = "afterBlunder" | "flagged" | "possible" | "streak";

export interface Example extends ErrorMove {
    game: Game;
    tilt: TiltReason | null;
}

/** `examples`: up to three to show; `pool`: the errors behind the finding, worst first, for training. */
type Base = {
    severity: Severity;
    examples: Example[];
    pool: Example[];
    /** The finding's measure per game, oldest first, for a sparkline. */
    series?: number[];
    lowerIsBetter?: boolean;
};
export type Finding = Base &
    (
        | { kind: "phase"; phase: Phase; accuracy: number; best: Phase; bestAccuracy: number }
        | { kind: "blunders"; share: number; perGame: number }
        | { kind: "misses"; total: number; perGame: number }
        | { kind: "theme"; theme: Theme; count: number; share: number }
        | { kind: "tilt"; count: number; share: number; afterBlunder: number; context: number }
        | { kind: "conversion"; lost: number; total: number }
        | { kind: "clock"; low: number; normal: number; moves: number }
        | { kind: "color"; weak: "white" | "black"; score: number; other: number }
        | {
              kind: "opening";
              name: string;
              color: "white" | "black";
              score: number;
              average: number;
              games: number;
          }
    );

/** Fewer analysed games than this give no report-based findings. */
export const MIN_ANALYZED = 10;
/** Errors up to this many plies (three own moves) after one of the player's blunders may count as tilt. */
export const AFTER_BLUNDER_PLIES = 6;
/** Below this winning chance the game is already lost: later errors say little about tilt. */
const STILL_PLAYING = 15;

export const score = (games: Game[]) => {
    const r = record(games);
    return r.total ? (r.won + r.draw / 2) / r.total : 0;
};

/** Seconds left below which a move counts as played in time trouble, or null without a clock. */
export function lowClock(timeControl: string) {
    if (!/^\d+(\+\d+)?$/.test(timeControl)) return null;
    const base = Number(timeControl.split("+")[0]);
    return base ? Math.max(10, base * 0.1) : null;
}

/**
 * Games played in a tilt context: flagged by the tilt detector (or marked by
 * hand), or started within 3 minutes of the end of a second consecutive loss
 * on the same account.
 */
export function tiltContext(all: Game[], flagged: Set<Game>, strong: Set<Game> = flagged) {
    const context = new Map<Game, TiltReason>();
    const last = new Map<string, Game[]>();
    for (const g of all) {
        const previous = last.get(g.file) ?? [];
        const [before, prior] = previous.slice(-2);
        if (flagged.has(g)) context.set(g, strong.has(g) ? "flagged" : "possible");
        else if (
            prior?.result === "Lost" &&
            before?.result === "Lost" &&
            prior.utc_time &&
            g.utc_time &&
            prior.elapsed != null
        ) {
            const gap = (g.at - prior.at) / 1000 - prior.elapsed;
            if (gap >= 0 && gap <= 180) context.set(g, "streak");
        }
        last.set(g.file, [...previous.slice(-1), g]);
    }
    return context;
}

function analyzed(games: Game[], scores: Map<string, Accuracy>) {
    return games.flatMap((game) => {
        const side = game.is_player_white ? "white" : "black";
        const data = game.report_hash ? scores.get(game.report_hash) : undefined;
        const m = data?.patterns?.[side];
        if (!m || m.moves < 5) return [];
        return [{ game, side, m, phases: data!.patterns!.phases, accuracy: data![side] }] as const;
    });
}

/**
 * Whether the player's move at `ply` was played much faster than their usual
 * pace in that game, outside time trouble. Null when the game has no clocks.
 */
export function rushedMove(game: Game, ply: number) {
    const limit = lowClock(game.time_control);
    if (limit === null || game.clocks.length < 6) return null;
    const inc = Number(game.time_control.split("+")[1] ?? 0);
    // clocks[k] is the player's clock after their move k + 1.
    const spent = (move: number) => {
        const before = game.clocks[move - 2],
            after = game.clocks[move - 1];
        return before == null || after == null ? null : before + inc - after;
    };
    const times = game.clocks
        .map((_, k) => (k ? spent(k + 1) : null))
        .filter((t): t is number => t !== null && t >= 0)
        .sort((a, b) => a - b);
    const move = Math.ceil(ply / 2);
    const own = spent(move),
        before = game.clocks[move - 2];
    if (own === null || before == null || times.length < 5) return null;
    if (before < limit) return false;
    const median = times[Math.floor(times.length / 2)];
    return own <= Math.max(2, median * 0.5);
}

/**
 * Whether an error is tilt, and why. Plain mistakes are not: a later error
 * must be serious, made while the game was still alive and, when the game has
 * clocks, played in a hurry. Only games of probable tilt (or marked by hand)
 * count every error.
 */
export function tiltReason(
    e: ErrorMove,
    list: ErrorMove[],
    game: Game,
    reason: TiltReason | undefined,
): TiltReason | null {
    if (reason === "flagged") return reason;
    const serious = e.kind === "blunder" || e.kind === "mistake";
    if (!serious || (e.winBefore ?? 100) < STILL_PLAYING) return null;
    const rushed = rushedMove(game, e.ply);
    const hurried = rushed ?? e.kind === "blunder";
    if (!hurried) return null;
    if (reason) return reason;
    const blunder = list.some(
        (b) => b.kind === "blunder" && b.ply < e.ply && e.ply - b.ply <= AFTER_BLUNDER_PLIES,
    );
    return blunder ? "afterBlunder" : null;
}

const loss = (e: ErrorMove) => (e.winBefore ?? 0) - (e.winAfter ?? 0);
/** The worst errors first; examples take at most one per game so they are varied. */
function pick(errors: Example[]) {
    const seen = new Set<Game>();
    const pool = [...errors].sort((a, b) => loss(b) - loss(a));
    return {
        examples: pool.filter((e) => !seen.has(e.game) && seen.add(e.game)).slice(0, 3),
        pool: pool.slice(0, 30),
    };
}

/**
 * Rule-based weak points over the selected games. Report-based rules use the
 * player's side of each saved analysis; results-based rules use every game.
 * Errors made in tilt (see `tiltContext` and `AFTER_BLUNDER_PLIES`) are kept
 * apart from the others.
 */
export function weaknesses(
    games: Game[],
    scores: Map<string, Accuracy>,
    context = new Map<Game, TiltReason>(),
) {
    const rows = analyzed(games, scores);
    const findings: Finding[] = [];
    const n = rows.length;
    const enough = n >= MIN_ANALYZED;

    // Each stored error with the reason it counts as tilt, if any.
    const errors: Example[] = rows.flatMap((r) => {
        const list = r.m.mistakes ?? [];
        return list.map((e) => ({
            ...e,
            game: r.game,
            tilt: tiltReason(e, list, r.game, context.get(r.game)),
        }));
    });
    const detailed = rows.filter((r) => r.m.mistakes).length;
    const calm = errors.filter((e) => !e.tilt);
    const tilted = errors.filter((e) => e.tilt);

    // Phases: mean of per-game phase accuracy, each phase needing 5 games.
    const phases = PHASES.map((phase) => {
        const values = rows.flatMap((r) => {
            const v = r.phases?.[phase][r.side];
            return v == null ? [] : [v];
        });
        return { phase, games: values.length, accuracy: values.length >= 5 ? mean(values) : null };
    });
    const known = phases.filter((p) => p.accuracy !== null);
    if (enough && known.length >= 2) {
        const sorted = [...known].sort((a, b) => a.accuracy! - b.accuracy!);
        const worst = sorted[0],
            best = sorted.at(-1)!;
        const gap = best.accuracy! - worst.accuracy!;
        if (gap >= 5)
            findings.push({
                kind: "phase",
                severity: gap >= 12 ? "high" : "medium",
                phase: worst.phase,
                accuracy: worst.accuracy!,
                best: best.phase,
                bestAccuracy: best.accuracy!,
                ...pick(calm.filter((e) => e.phase === worst.phase)),
            });
    }

    // Per game counts leave out tilt errors when the report lists its errors.
    const own = (r: (typeof rows)[number], kind: string, fallback: number) =>
        r.m.mistakes ? calm.filter((e) => e.game === r.game && e.kind === kind).length : fallback;
    const blunders = rows.map((r) => own(r, "blunder", r.m.counts.blunder));
    const blunderShare = n ? blunders.filter((b) => b > 0).length / n : 0;
    const blundersPerGame = mean(blunders) ?? 0;
    if (enough && blunderShare >= 0.4)
        findings.push({
            kind: "blunders",
            severity: blunderShare >= 0.6 ? "high" : "medium",
            share: blunderShare,
            perGame: blundersPerGame,
            ...pick(calm.filter((e) => e.kind === "blunder")),
        });

    // Reports that predate the "miss" category fall back to missed tactics.
    const misses = rows.map((r) => own(r, "miss", r.m.counts.miss ?? r.m.missedTactics ?? 0));
    const missTotal = misses.reduce((a, b) => a + b, 0);
    const missesPerGame = n ? missTotal / n : 0;
    if (enough && missesPerGame >= 0.5)
        findings.push({
            kind: "misses",
            severity: missesPerGame >= 1 ? "high" : "medium",
            total: missTotal,
            perGame: missesPerGame,
            ...pick(calm.filter((e) => e.kind === "miss")),
        });

    // Recurring tactical themes among the errors made outside tilt.
    const themes = THEMES.filter((t) => t !== "other").map((theme) => {
        const list = calm.filter((e) => e.theme === theme);
        return {
            theme,
            count: list.length,
            share: calm.length ? list.length / calm.length : 0,
            list,
        };
    });
    if (detailed >= MIN_ANALYZED)
        findings.push(
            ...themes
                .filter((t) => t.count >= 4 && t.share >= 0.15)
                .sort((a, b) => b.count - a.count)
                .slice(0, 3)
                .map((t): Finding => ({
                    kind: "theme",
                    severity: t.share >= 0.3 ? "high" : "medium",
                    theme: t.theme,
                    count: t.count,
                    share: t.share,
                    ...pick(t.list),
                })),
        );

    const tiltShare = errors.length ? tilted.length / errors.length : 0;
    if (detailed >= MIN_ANALYZED && tilted.length >= 5 && tiltShare >= 0.2)
        findings.push({
            kind: "tilt",
            severity: tiltShare >= 0.35 ? "high" : "medium",
            count: tilted.length,
            share: tiltShare,
            afterBlunder: tilted.filter((e) => e.tilt === "afterBlunder").length,
            context: tilted.filter((e) => e.tilt !== "afterBlunder").length,
            ...pick(tilted),
        });

    const winning = rows.filter((r) => r.m.hadWinningPosition);
    const thrown = winning.filter((r) => r.game.result !== "Won");
    if (winning.length >= 5 && thrown.length / winning.length >= 0.2)
        findings.push({
            kind: "conversion",
            severity: thrown.length / winning.length >= 0.35 ? "high" : "medium",
            lost: thrown.length,
            total: winning.length,
            // The moment the advantage slipped away.
            ...pick(
                errors.filter(
                    (e) => (e.winBefore ?? 0) >= 70 && thrown.some((r) => r.game === e.game),
                ),
            ),
        });

    // Error rate for moves started with little time left versus the rest.
    // clocks[k] is the player's clock after their move k + 1.
    let lowMoves = 0,
        lowErrors = 0,
        otherMoves = 0,
        otherErrors = 0;
    const hurried: Example[] = [];
    const lowByGame = new Map<Game, { moves: number; errors: number }>();
    for (const r of rows) {
        const limit = lowClock(r.game.time_control);
        const moves = r.m.errors;
        if (limit === null || !moves || r.game.clocks.length < 2) continue;
        for (let move = 2; move <= r.game.clocks.length; move++) {
            const before = r.game.clocks[move - 2];
            if (before == null) continue;
            const error = moves.includes(move);
            if (before < limit) {
                lowMoves++;
                if (error) lowErrors++;
                const slot = lowByGame.get(r.game) ?? { moves: 0, errors: 0 };
                slot.moves++;
                if (error) slot.errors++;
                lowByGame.set(r.game, slot);
                hurried.push(
                    ...errors.filter((e) => e.game === r.game && Math.ceil(e.ply / 2) === move),
                );
            } else {
                otherMoves++;
                if (error) otherErrors++;
            }
        }
    }
    const lowRate = lowMoves ? lowErrors / lowMoves : 0;
    const otherRate = otherMoves ? otherErrors / otherMoves : 0;
    if (
        lowMoves >= 30 &&
        otherMoves >= 100 &&
        lowRate >= otherRate * 1.5 &&
        lowRate - otherRate >= 0.03
    )
        findings.push({
            kind: "clock",
            severity: lowRate >= otherRate * 2.5 ? "high" : "medium",
            low: lowRate,
            normal: otherRate,
            moves: lowMoves,
            ...pick(hurried),
        });

    const white = games.filter((g) => g.is_player_white);
    const black = games.filter((g) => !g.is_player_white);
    if (white.length >= 10 && black.length >= 10) {
        const w = score(white),
            b = score(black);
        if (Math.abs(w - b) >= 0.1)
            findings.push({
                kind: "color",
                severity: Math.abs(w - b) >= 0.2 ? "high" : "medium",
                weak: w < b ? "white" : "black",
                score: Math.min(w, b),
                other: Math.max(w, b),
                examples: [],
                pool: [],
            });
    }

    // Opening families per colour, at least 5 games, well below the player's own average.
    const average = score(games);
    const families = new Map<string, Game[]>();
    for (const g of games) {
        const name = g.opening?.split(":")[0].trim();
        if (!name) continue;
        const key = JSON.stringify([name, g.is_player_white]);
        families.set(key, [...(families.get(key) ?? []), g]);
    }
    findings.push(
        ...Array.from(families, ([key, list]) => {
            const [name, isWhite] = JSON.parse(key) as [string, boolean];
            return { name, color: isWhite ? "white" : "black", list, score: score(list) } as const;
        })
            .filter((o) => o.list.length >= 5 && average - o.score >= 0.15)
            .sort(
                (a, b) => (average - b.score) * b.list.length - (average - a.score) * a.list.length,
            )
            .slice(0, 3)
            .map((o): Finding => ({
                kind: "opening",
                severity: average - o.score >= 0.25 ? "high" : "medium",
                name: o.name,
                color: o.color,
                score: o.score,
                average,
                games: o.list.length,
                ...pick(calm.filter((e) => o.list.includes(e.game))),
            })),
    );

    const points = (r: Game) => (r.result === "Won" ? 1 : r.result === "Drawn" ? 0.5 : 0);
    const countIn = (r: (typeof rows)[number], test: (e: Example) => boolean) =>
        r.m.mistakes ? errors.filter((e) => e.game === r.game && test(e)).length : null;
    const values = <T>(list: T[], fn: (item: T) => number | null | undefined) =>
        list.flatMap((item) => {
            const v = fn(item);
            return v == null ? [] : [v];
        });
    for (const f of findings) {
        switch (f.kind) {
            case "phase":
                f.series = values(rows, (r) => r.phases?.[f.phase][r.side]);
                break;
            case "blunders":
                f.series = blunders;
                f.lowerIsBetter = true;
                break;
            case "misses":
                f.series = misses;
                f.lowerIsBetter = true;
                break;
            case "theme":
                f.series = values(rows, (r) => countIn(r, (e) => !e.tilt && e.theme === f.theme));
                f.lowerIsBetter = true;
                break;
            case "tilt":
                f.series = values(rows, (r) => countIn(r, (e) => !!e.tilt));
                f.lowerIsBetter = true;
                break;
            case "conversion":
                f.series = winning.map((r) => points(r.game));
                break;
            case "clock":
                f.series = values(rows, (r) => {
                    const low = lowByGame.get(r.game);
                    return low ? low.errors / low.moves : null;
                });
                f.lowerIsBetter = true;
                break;
            case "color":
                f.series = games
                    .filter((g) => g.is_player_white === (f.weak === "white"))
                    .map(points);
                break;
            case "opening":
                f.series = games
                    .filter(
                        (g) =>
                            g.is_player_white === (f.color === "white") &&
                            g.opening?.split(":")[0].trim() === f.name,
                    )
                    .map(points);
                break;
        }
    }

    findings.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "high" ? -1 : 1));
    const accuracies = rows.flatMap((r) => (r.accuracy == null ? [] : [r.accuracy]));
    return {
        findings,
        analyzed: n,
        /** Games whose report lists its errors (older reports are re-indexed on load). */
        detailed,
        errors,
        profile: {
            accuracy: mean(accuracies),
            phases,
            themes: themes.map(({ theme, count, share }) => ({ theme, count, share })),
            blundersPerGame: n ? blundersPerGame : null,
            missesPerGame: n ? missesPerGame : null,
            conversion: winning.length ? (winning.length - thrown.length) / winning.length : null,
            winning: winning.length,
            lowRate: lowMoves ? lowRate : null,
            otherRate: otherMoves ? otherRate : null,
            tiltShare: errors.length ? tiltShare : null,
            score: games.length ? average : null,
        },
    };
}
export type WeaknessReport = ReturnType<typeof weaknesses>;
export type Profile = WeaknessReport["profile"];

/** Weak points per time control, for speeds with enough analysed games. */
export function bySpeed(
    games: Game[],
    scores: Map<string, Accuracy>,
    context: Map<Game, TiltReason>,
) {
    const speeds = new Map<string, Game[]>();
    for (const g of games) speeds.set(g.speed, [...(speeds.get(g.speed) ?? []), g]);
    return Array.from(speeds, ([speed, list]) => {
        const report = weaknesses(list, scores, context);
        const top = [...report.profile.themes].sort((a, b) => b.count - a.count)[0];
        return {
            speed,
            games: list.length,
            analyzed: report.analyzed,
            profile: report.profile,
            topTheme: top && top.count > 0 ? top.theme : null,
        };
    })
        .filter((s) => s.analyzed >= 5)
        .sort((a, b) => b.games - a.games);
}

/** Lower is better for these profile values; higher for the rest. */
const LOWER_IS_BETTER = new Set(["blundersPerGame", "missesPerGame", "lowRate", "tiltShare"]);
export type TrendKey =
    | "accuracy"
    | "blundersPerGame"
    | "missesPerGame"
    | "conversion"
    | "lowRate"
    | "tiltShare"
    | "score";

/** Change of a profile value against the previous window: +1 better, -1 worse, 0 steady. */
export function trend(current: Profile, previous: Profile | null | undefined, key: TrendKey) {
    const now = current[key],
        before = previous?.[key];
    if (now == null || before == null) return null;
    // Relative changes below these steps are noise for a few dozen games.
    const step =
        key === "accuracy" ? 2 : key === "blundersPerGame" || key === "missesPerGame" ? 0.15 : 0.05;
    const delta = now - before;
    const sign = Math.abs(delta) < step ? 0 : delta > 0 ? 1 : -1;
    return { before, direction: LOWER_IS_BETTER.has(key) ? -sign : sign };
}

/**
 * Direction of a finding's series: the newest third against the oldest third.
 * Null with fewer than six games.
 */
export function seriesTrend(series: number[] | undefined, lowerIsBetter = false) {
    if (!series || series.length < 6) return null;
    const third = Math.max(2, Math.floor(series.length / 3));
    const first = mean(series.slice(0, third))!,
        last = mean(series.slice(-third))!;
    const scale = Math.max(Math.abs(first), Math.abs(last), 0.1);
    const change = (last - first) / scale;
    if (Math.abs(change) < 0.15) return "stable" as const;
    return change < 0 === lowerIsBetter ? ("improving" as const) : ("worsening" as const);
}

/** A rolling mean of the series, at most `points` long, for drawing. */
export function smooth(series: number[], points = 16) {
    if (series.length < 2) return series;
    const k = Math.max(2, Math.round(series.length / 5));
    const rolled = series.map((_, i) => mean(series.slice(Math.max(0, i - k + 1), i + 1))!);
    if (rolled.length <= points) return rolled;
    return Array.from(
        { length: points },
        (_, i) => rolled[Math.round((i * (rolled.length - 1)) / (points - 1))],
    );
}
