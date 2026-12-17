import { estimateGameRating } from "@/utils/classification/gameRating";
import type { Accuracy } from "./accuracy";
import type { Game } from "./stats";

export type Level = "unknown" | "normal" | "below" | "possible" | "likely" | "very";
export type Signal =
    | "drop"
    | "streak"
    | "blunders"
    | "fast"
    | "rush"
    | "slide"
    | "acpl"
    | "restart"
    | "advantage";
export type Overrides = Record<string, boolean>;
const BEHAVIOUR: Signal[] = ["fast", "rush", "slide", "restart"];
/** Levels that count as tilt, from least to most confident. */
export const TILT_LEVELS: Level[] = ["possible", "likely", "very"];

export function tiltKey(g: Game) {
    // Identical main lines can belong to different games or accounts.
    return JSON.stringify([
        g.site,
        g.player,
        g.date,
        g.utc_time,
        g.opponent,
        g.is_player_white,
        g.report_hash,
    ]);
}

export function mean(values: number[]) {
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}
function longest(indices: number[]) {
    let length = 0,
        best = 0,
        previous = -2;
    for (const i of indices) {
        length = previous + 1 === i ? length + 1 : 1;
        previous = i;
        best = Math.max(best, length);
    }
    return best;
}

export function pace(g: Game, errors: number[]) {
    if (!/^\d+(\+\d+)?$/.test(g.time_control)) return null;
    const [base, inc = 0] = g.time_control.split("+").map(Number);
    if (!base) return null;
    const times: number[] = [];
    const instant: number[] = [];
    for (let i = 4; i < g.clocks.length; i++) {
        const prev = g.clocks[i - 1],
            now = g.clocks[i];
        if (prev == null || now == null || now < Math.max(15, base * 0.15)) continue;
        const spent = prev + inc - now;
        if (spent < 0) continue;
        times.push(spent);
        if (spent <= 1.5) instant.push(i + 1);
    }
    if (times.length < 6) return null;
    const rushed = errors.some((n) => [1, 2, 3].every((k) => instant.includes(n + k)));
    return { seconds: mean(times)!, rushed, quick: longest(instant) };
}

function observation(game: Game, score: Accuracy | undefined) {
    const side = game.is_player_white ? "white" : "black";
    const m = score?.patterns?.[side];
    const errors = m?.errors ?? [];
    return {
        game,
        accuracy: score?.[side] ?? null,
        pace: pace(game, errors),
        streak: longest(errors),
        finalWin: m?.final_win,
        blunders: m?.counts.blunder ?? 0,
        cp: m?.averageCpLoss,
        moves: m?.moves ?? 0,
        rating:
            m?.meanLoss == null
                ? null
                : estimateGameRating({
                      meanLoss: m.meanLoss,
                      moves: m.moves,
                      rating: game.player_elo,
                  }),
    };
}

type Observation = ReturnType<typeof observation>;
function assess(row: Observation, history: Observation[]) {
    const analyzed = history.filter((r) => r.accuracy !== null && r.moves >= 10);
    const values = analyzed.map((r) => r.accuracy!);
    const baseline = mean(values);
    const signals: Signal[] = [];
    const result = (level: Level) => ({ ...row, level, signals, baseline, sample: values.length });
    if (values.length < 10 || baseline === null || row.accuracy === null || row.moves < 10)
        return result("unknown");
    const deviation = Math.sqrt(mean(values.map((a) => (a - baseline) ** 2))!);
    const drop = baseline - row.accuracy;
    if (drop < Math.max(8, deviation)) return result("normal");
    signals.push("drop");
    if (row.streak >= 2) signals.push("streak");
    const blunderRate = mean(analyzed.map((r) => r.blunders / r.moves))!;
    if (row.blunders >= 3 && row.blunders / row.moves > blunderRate * 1.75)
        signals.push("blunders");
    const cp = mean(analyzed.flatMap((r) => (r.cp == null ? [] : [r.cp])));
    if (cp !== null && row.cp != null && row.cp > Math.max(cp * 1.7, cp + 40)) signals.push("acpl");
    const times = history.flatMap((r) =>
        r.pace && r.game.time_control === row.game.time_control ? [r.pace.seconds] : [],
    );
    if (row.pace && times.length >= 5) {
        const usual = mean(times)!;
        if (row.pace.seconds < usual * 0.55 && row.pace.quick >= 3) signals.push("fast");
        if (row.pace.rushed && usual >= 3) signals.push("rush");
    }
    if (
        row.game.result === "Lost" &&
        (row.finalWin ?? 0) >= 90 &&
        (row.game.clocks.at(-1) ?? 0) > 15
    )
        signals.push("advantage");
    const prior = history.at(-1)?.game;
    if (prior?.result === "Lost" && prior.utc_time && row.game.utc_time && prior.elapsed != null) {
        const gap = (row.game.at - prior.at) / 1000 - prior.elapsed;
        if (gap >= 0 && gap <= 20) signals.push("restart");
    }
    const previous = history.slice(-2);
    if (
        row.game.utc_time &&
        previous.every(
            (r) =>
                r.game.utc_time &&
                r.game.result === "Lost" &&
                row.game.at > r.game.at &&
                row.game.at - r.game.at <= 60 * 60 * 1000 &&
                r.accuracy !== null &&
                r.accuracy < baseline - 5,
        ) &&
        previous[0].accuracy! > previous[1].accuracy! &&
        previous[1].accuracy! > row.accuracy
    )
        signals.push("slide");

    // Correlated quality metrics alone cannot establish a change of behaviour.
    const behaviour =
        signals.includes("fast") ||
        signals.includes("rush") ||
        signals.includes("slide") ||
        (signals.includes("restart") && row.streak >= 2);
    const burst = row.streak >= 3 && signals.includes("blunders");
    if (drop < Math.max(12, 1.25 * deviation) || (!behaviour && !burst)) return result("below");
    const severe = drop >= Math.max(20, 1.75 * deviation);
    // Confidence grows as independent signals stack up on top of the drop.
    const stacked = signals.length - 1;
    const habits = signals.filter((s) => BEHAVIOUR.includes(s)).length;
    const likely =
        (behaviour && severe && (row.streak >= 2 || signals.includes("blunders"))) || stacked >= 4;
    if (likely && (habits >= 2 || stacked >= 5)) return result("very");
    if (likely || stacked >= 3) return result("likely");
    return result("possible");
}

export function detectTilt(games: Game[], scores: Map<string, Accuracy>) {
    const pools = new Map<string, Observation[]>();
    return games.map((game) => {
        const key = JSON.stringify([game.file, game.player, game.speed]);
        const history = pools.get(key) ?? [];
        const row = observation(game, game.report_hash ? scores.get(game.report_hash) : undefined);
        const evaluated = assess(row, history);
        history.push(row);
        if (history.length > 50) history.shift();
        pools.set(key, history);
        return { ...evaluated, key: tiltKey(game) };
    });
}
export type TiltRow = ReturnType<typeof detectTilt>[number];
export function flagged(row: TiltRow, overrides: Overrides) {
    return overrides[row.key] ?? TILT_LEVELS.includes(row.level);
}
