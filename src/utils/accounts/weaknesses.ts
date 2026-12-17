import type { Accuracy } from "./accuracy";
import { mean } from "./tilt";
import { record, type Game } from "./stats";

export const PHASES = ["opening", "middlegame", "endgame"] as const;
export type Phase = (typeof PHASES)[number];
export type Severity = "high" | "medium";

export type Finding =
    | {
          kind: "phase";
          severity: Severity;
          phase: Phase;
          accuracy: number;
          best: Phase;
          bestAccuracy: number;
      }
    | { kind: "blunders"; severity: Severity; share: number; perGame: number }
    | { kind: "misses"; severity: Severity; total: number; perGame: number }
    | { kind: "conversion"; severity: Severity; lost: number; total: number }
    | { kind: "clock"; severity: Severity; low: number; normal: number; moves: number }
    | { kind: "color"; severity: Severity; weak: "white" | "black"; score: number; other: number }
    | {
          kind: "opening";
          severity: Severity;
          name: string;
          color: "white" | "black";
          score: number;
          average: number;
          games: number;
      };

/** Fewer analysed games than this give no report-based findings. */
export const MIN_ANALYZED = 10;

const score = (games: Game[]) => {
    const r = record(games);
    return r.total ? (r.won + r.draw / 2) / r.total : 0;
};

/** Seconds left below which a move counts as played in time trouble, or null without a clock. */
export function lowClock(timeControl: string) {
    if (!/^\d+(\+\d+)?$/.test(timeControl)) return null;
    const base = Number(timeControl.split("+")[0]);
    return base ? Math.max(10, base * 0.1) : null;
}

function analyzed(games: Game[], scores: Map<string, Accuracy>) {
    return games.flatMap((game) => {
        const side = game.is_player_white ? "white" : "black";
        const patterns = game.report_hash ? scores.get(game.report_hash)?.patterns : null;
        const m = patterns?.[side];
        if (!m || m.moves < 5) return [];
        return [{ game, side, m, phases: patterns!.phases }] as const;
    });
}

/**
 * Rule-based weak points over the selected games. Report-based rules use the
 * player's side of each saved analysis; results-based rules use every game.
 */
export function weaknesses(games: Game[], scores: Map<string, Accuracy>) {
    const rows = analyzed(games, scores);
    const findings: Finding[] = [];
    const n = rows.length;

    // Phases: mean of per-game phase accuracy, each phase needing 5 games.
    const phases = PHASES.map((phase) => {
        const values = rows.flatMap((r) => {
            const v = r.phases?.[phase][r.side];
            return v == null ? [] : [v];
        });
        return { phase, games: values.length, accuracy: values.length >= 5 ? mean(values) : null };
    });
    const known = phases.filter((p) => p.accuracy !== null);
    if (n >= MIN_ANALYZED && known.length >= 2) {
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
            });
    }

    const blunders = rows.map((r) => r.m.counts.blunder);
    const blunderShare = n ? blunders.filter((b) => b > 0).length / n : 0;
    const blundersPerGame = mean(blunders) ?? 0;
    if (n >= MIN_ANALYZED && blunderShare >= 0.4)
        findings.push({
            kind: "blunders",
            severity: blunderShare >= 0.6 ? "high" : "medium",
            share: blunderShare,
            perGame: blundersPerGame,
        });

    // Reports that predate the "miss" category fall back to missed tactics.
    const misses = rows.map((r) => r.m.counts.miss ?? r.m.missedTactics ?? 0);
    const missTotal = misses.reduce((a, b) => a + b, 0);
    const missesPerGame = n ? missTotal / n : 0;
    if (n >= MIN_ANALYZED && missesPerGame >= 0.5)
        findings.push({
            kind: "misses",
            severity: missesPerGame >= 1 ? "high" : "medium",
            total: missTotal,
            perGame: missesPerGame,
        });

    const winning = rows.filter((r) => r.m.hadWinningPosition);
    const thrown = winning.filter((r) => r.game.result !== "Won").length;
    if (winning.length >= 5 && thrown / winning.length >= 0.2)
        findings.push({
            kind: "conversion",
            severity: thrown / winning.length >= 0.35 ? "high" : "medium",
            lost: thrown,
            total: winning.length,
        });

    // Error rate for moves started with little time left versus the rest.
    // clocks[k] is the player's clock after their move k + 1.
    let lowMoves = 0,
        lowErrors = 0,
        otherMoves = 0,
        otherErrors = 0;
    for (const r of rows) {
        const limit = lowClock(r.game.time_control);
        const errors = r.m.errors;
        if (limit === null || !errors || r.game.clocks.length < 2) continue;
        for (let move = 2; move <= r.game.clocks.length; move++) {
            const before = r.game.clocks[move - 2];
            if (before == null) continue;
            const error = errors.includes(move);
            if (before < limit) {
                lowMoves++;
                if (error) lowErrors++;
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
            })),
    );

    findings.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "high" ? -1 : 1));
    return {
        findings,
        analyzed: n,
        profile: {
            phases,
            blundersPerGame: n ? blundersPerGame : null,
            missesPerGame: n ? missesPerGame : null,
            conversion: winning.length ? (winning.length - thrown) / winning.length : null,
            winning: winning.length,
            lowRate: lowMoves ? lowRate : null,
            otherRate: otherMoves ? otherRate : null,
        },
    };
}
export type WeaknessReport = ReturnType<typeof weaknesses>;
