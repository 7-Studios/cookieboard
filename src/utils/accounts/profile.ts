import type { ProfileSample } from "@/bindings";
import { CLASSIFICATIONS } from "@/utils/classification/types";
import type { Accuracy } from "./accuracy";
import { moveTimes } from "./moveTime";
import type { Game } from "./stats";
import { lowClock } from "./weaknesses";

const RESULTS = { Won: "won", Drawn: "drawn", Lost: "lost" } as const;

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
        result: RESULTS[game.result],
        date: game.date,
        rapid: game.speed === "rapid",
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
