import type { Color } from "chessops";
import type { OutcomeBadge, OutcomeBadgeKind } from "../../utils/gameOutcome";
import "./GameOutcomeBadges.css";

const ART: Record<OutcomeBadgeKind, { background: string; path: string }> = {
  winner: {
    background: "#527e37",
    path: "M21 40l15 9 14-21 14 21 15-9-5 29c-13 7-35 7-48 0zM27 76c12 4 34 4 46 0l-1 5c-14 5-30 5-44 0z",
  },
  checkmate: {
    background: "#b83c42",
    path: "M17 73h65v6H17zM25 66l16-13c-4-7-2-16 6-19l10-4-2-7 5-2 3 8 8-3 2 6-8 3 3 9-6 3-3-7-7 3c-2 2-3 5-1 8l7 12 8 3v4H25z",
  },
  resignation: {
    background: "#b83c42",
    path: "M24 24h6v56h-6zM35 27c13-10 25 8 42-2v32c-17 10-29-8-42 2z",
  },
  timeout: {
    background: "#b83c42",
    path: "M50 21a29 29 0 1 0 0 58 29 29 0 0 0 0-58zm0 7a22 22 0 1 1 0 44 22 22 0 0 1 0-44zm-3 6h6v14l10 7-4 5-12-9z",
  },
  loss: {
    background: "#b83c42",
    path: "M29 42h42v16H29z",
  },
  draw: {
    background: "#525d78",
    path: "M28 36h44v8H28zm0 20h44v8H28z",
  },
};

function art(kind: OutcomeBadgeKind) {
  const { background, path } = ART[kind];
  return `<circle cx="50" cy="51" r="47" fill="#221b20" fill-opacity=".42"/>
    <circle cx="50" cy="48.5" r="47" fill="${background}" stroke="#fff" stroke-opacity=".2"/>
    <path fill="#fff9ee" fill-rule="evenodd" d="${path}"/>`;
}

export function outcomeBadgeShape(kind: OutcomeBadgeKind, onRight: boolean, onTop: boolean) {
  const x = onRight ? 59 : 74.5;
  const y = onTop ? 1 : -14.5;
  return `<svg x="${x}" y="${y}" width="39" height="39" viewBox="0 0 100 100" overflow="visible"><g class="cb-outcome-pop">${art(kind)}</g></svg>`;
}

export function GameOutcomeBadges({
  badges,
  orientation,
  describe,
  positionKey,
}: {
  badges: OutcomeBadge[];
  orientation: Color;
  describe: (badge: OutcomeBadge) => string;
  positionKey: string;
}) {
  if (!badges.length) return null;
  return (
    <svg
      className="cb-game-outcomes"
      viewBox="0 0 800 800"
      aria-label={badges.map(describe).join(" · ")}
      role="img"
    >
      {badges.map((badge) => {
        const screen = orientation === "white" ? badge.square : 63 - badge.square;
        const col = screen % 8;
        const row = 7 - Math.floor(screen / 8);
        const x = col * 100 + (col === 7 ? 59 : 74.5);
        const y = row * 100 + (row === 0 ? 1 : -14.5);
        return (
          <svg
            key={positionKey + badge.color + badge.kind}
            data-outcome={badge.kind}
            x={x}
            y={y}
            width={39}
            height={39}
            viewBox="0 0 100 100"
            overflow="visible"
          >
            <title>{describe(badge)}</title>
            <g className="cb-outcome-pop" dangerouslySetInnerHTML={{ __html: art(badge.kind) }} />
          </svg>
        );
      })}
    </svg>
  );
}
