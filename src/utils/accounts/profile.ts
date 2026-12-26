import type { ProfileSample } from "@/bindings";
import { CLASSIFICATIONS } from "@/utils/classification/types";
import type { Accuracy } from "./accuracy";
import { moveTimes } from "./moveTime";
import type { Game } from "./stats";
import { lowClock } from "./weaknesses";

export type ProfileLimit = number | "year";

export function selectProfileGames(
    games: Game[],
    speed: string,
    until: string,
    limit: ProfileLimit,
    year = new Date().getFullYear(),
) {
    const seen = new Set<string>();
    const matching = games.filter((game) => {
        if (speed !== "all" && game.speed !== speed) return false;
        const date = game.date.replaceAll(".", "-");
        if (until && (!game.at || date > until)) return false;
        if (limit === "year" && (!game.at || !date.startsWith(year + "-"))) return false;
        // A repeated line in a different game is useful evidence. Only skip exact timed duplicates.
        if (game.report_hash && game.utc_time && game.at) {
            const key = [game.at, game.is_player_white, game.report_hash].join("/");
            if (seen.has(key)) return false;
            seen.add(key);
        }
        return true;
    });
    return limit === "year" ? matching : matching.slice(-limit);
}

export function profileSample(game: Game, line: string, report?: Accuracy): ProfileSample {
    const side = game.is_player_white ? "white" : "black";
    const pattern = report?.patterns?.[side];
    const limit = lowClock(game.time_control);
    const seconds = moveTimes(game);
    const errors = Array.from(pattern?.classes ?? "", (code) => {
        const grade = CLASSIFICATIONS[Number(code)];
        if (!grade) return null;
        return grade === "blunder" || grade === "mistake" || grade === "miss";
    });
    return {
        line,
        white: game.is_player_white,
        rating: Math.max(0, game.player_elo),
        errors,
        seconds,
        // The decision was made with the clock left from the previous own move.
        pressure: game.clocks.map((_, i) => {
            const before = game.clocks[i - 1];
            return before != null && limit != null && before <= limit;
        }),
    };
}
