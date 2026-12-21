import { opposite, type Color, type Position, type Square } from "chessops";

export type OutcomeBadgeKind = "winner" | "checkmate" | "resignation" | "timeout" | "loss" | "draw";
export type OutcomeBadge = { kind: OutcomeBadgeKind; color: Color; square: Square };
export type RecordedOutcome = { result?: string; termination?: string };

export function gameOutcomeBadges(position: Position, recorded?: RecordedOutcome): OutcomeBadge[] {
    const actual = position.outcome();
    const winner =
        actual !== undefined
            ? actual.winner
            : recorded?.result === "1-0"
              ? "white"
              : recorded?.result === "0-1"
                ? "black"
                : undefined;
    const markers: [Color, OutcomeBadgeKind][] = [];

    if (winner) {
        const reason = recorded?.termination ?? "";
        const losingBadge = actual
            ? "checkmate"
            : /\bresign/i.test(reason)
              ? "resignation"
              : /\b(?:time\s*(?:forfeit|out)|on time|flagged|ran out of time)\b/i.test(reason)
                ? "timeout"
                : "loss";
        markers.push([winner, "winner"], [opposite(winner), losingBadge]);
    } else if (actual || recorded?.result === "1/2-1/2") {
        markers.push(["white", "draw"], ["black", "draw"]);
    }

    return markers.flatMap(([color, kind]) => {
        const square = position.board.kingOf(color);
        return square === undefined ? [] : [{ color, kind, square }];
    });
}
