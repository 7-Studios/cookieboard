import type { Game } from "./stats";

export const SAMPLE_SIZES = [50, 100, 200, 500, "year"] as const;
export type SampleSize = (typeof SAMPLE_SIZES)[number];
export type SampleMix = "mix" | "rapid" | "blitz";

/** Which games a profile is made from. Bullet, daily games and variants never count. */
export interface SampleSettings {
    size: SampleSize;
    mix: SampleMix;
    /** Percentage of rapid games in a mixed sample. */
    rapidShare: number;
    /** Last day included, as YYYY-MM-DD, or empty. */
    until: string;
}

export const DEFAULT_SAMPLE: SampleSettings = { size: 200, mix: "mix", rapidShare: 60, until: "" };

export interface SpeedCount {
    rapid: number;
    blitz: number;
}

/** Games wanted of each speed when there are enough of both. */
export function idealSplit({ size, mix, rapidShare }: SampleSettings): SpeedCount {
    const total = size === "year" ? Infinity : size;
    if (mix === "rapid") return { rapid: total, blitz: 0 };
    if (mix === "blitz") return { rapid: 0, blitz: total };
    if (size === "year") return { rapid: total, blitz: total };
    const rapid = Math.round((size * rapidShare) / 100);
    return { rapid, blitz: size - rapid };
}

/** The ideal split, with the places one speed cannot fill given to the other. */
export function splitSample(available: SpeedCount, settings: SampleSettings): SpeedCount {
    const ideal = idealSplit(settings);
    const rapid = Math.min(available.rapid, ideal.rapid);
    const blitz = Math.min(available.blitz, ideal.blitz);
    if (settings.mix !== "mix" || settings.size === "year") return { rapid, blitz };
    return {
        rapid: Math.min(available.rapid, settings.size - blitz),
        blitz: Math.min(available.blitz, settings.size - rapid),
    };
}

const day = (game: Game) => game.date.replaceAll(".", "-");

/** The rapid and blitz games the settings allow, without duplicates, oldest first. */
export function eligibleGames(games: Game[], settings: SampleSettings, year: number) {
    const seen = new Set<string>();
    return games.filter((game) => {
        if (game.speed !== "rapid" && game.speed !== "blitz") return false;
        if (settings.mix !== "mix" && game.speed !== settings.mix) return false;
        if (settings.until && (!game.at || day(game) > settings.until)) return false;
        if (settings.size === "year" && (!game.at || !day(game).startsWith(year + "-")))
            return false;
        // The same line in another game is useful evidence. Only skip exact timed duplicates.
        if (game.report_hash && game.utc_time && game.at) {
            const key = [game.at, game.is_player_white, game.report_hash].join("/");
            if (seen.has(key)) return false;
            seen.add(key);
        }
        return true;
    });
}

export function countSpeeds(games: Game[]): SpeedCount {
    const rapid = games.filter((g) => g.speed === "rapid").length;
    return { rapid, blitz: games.length - rapid };
}

/** The most recent games of each speed, back in chronological order for training and tests. */
export function selectProfileGames(
    games: Game[],
    settings: SampleSettings,
    year = new Date().getFullYear(),
) {
    const eligible = eligibleGames(games, settings, year);
    const left = splitSample(countSpeeds(eligible), settings);
    const picked = new Set<Game>();
    for (const game of eligible.toReversed()) {
        const speed = game.speed as keyof SpeedCount;
        if (left[speed] > 0) {
            left[speed]--;
            picked.add(game);
        }
    }
    return eligible.filter((game) => picked.has(game));
}

export type Reliability = "low" | "medium" | "high";

/** How far a sample of games can be trusted, from the games with the color that matters. */
export function sampleReliability(games: number): Reliability {
    return games >= 60 ? "high" : games >= 20 ? "medium" : "low";
}

/** The same for one position, where a handful of games says little about a habit. */
export function positionReliability(games: number): Reliability {
    return games >= 20 ? "high" : games >= 5 ? "medium" : "low";
}
