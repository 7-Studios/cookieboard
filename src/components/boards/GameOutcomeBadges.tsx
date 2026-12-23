import type { CSSProperties } from "react";
import type { Color } from "chessops";
import type { OutcomeBadge, OutcomeBadgeKind } from "../../utils/gameOutcome";
import "./GameOutcomeBadges.css";

const ART: Record<OutcomeBadgeKind, { background: string; path: string }> = {
  winner: {
    background: "#83b84f",
    path: "M19 32Q19 28 23 30L37 40 48 19Q50 15 52 19L63 40 77 30Q81 28 81 32L80 64Q50 75 20 64Z",
  },
  checkmate: {
    background: "#e02828",
    path: "M24 38Q22 38 22 40V43H20Q18 43 18 46V50Q18 53 20 53H22V56Q22 58 24 58H33C34 78 46 86 60 72L68 64Q73 71 80 70Q82 70 82 68V28Q82 26 80 26Q73 25 68 32L60 24C46 10 34 18 33 38ZM46 43Q45 30 51 35L59 43ZM46 53H59L51 61Q45 66 46 53Z",
  },
  resignation: {
    background: "#e02828",
    path: "M29 21Q32 21 32 24V73Q32 76 29 76Q26 76 26 73V24Q26 21 29 21ZM37 25C53 19 63 33 82 25V63C63 71 53 57 37 63Z",
  },
  timeout: {
    background: "#e02828",
    path: "M50 21a29 29 0 1 0 0 58 29 29 0 0 0 0-58zm0 7a22 22 0 1 1 0 44 22 22 0 0 1 0-44zm-3 6h6v14l10 7-4 5-12-9z",
  },
  loss: {
    background: "#e02828",
    path: "M19 32Q19 28 23 30L37 40 48 19Q50 15 52 19L63 40 77 30Q81 28 81 32L80 64Q50 75 20 64Z",
  },
  draw: {
    background: "#525d78",
    path: "M28 36h44v8H28zm0 20h44v8H28z",
  },
};

function art({ kind, color }: OutcomeBadge, disc = true) {
  const { background, path } = ART[kind];
  const rotation = kind === "resignation" ? -15 : kind === "loss" ? 180 : 0;
  const ink = kind === "checkmate" && color === "black" ? "#000" : "#fff";
  const base = `<circle cx="50" cy="52.5" r="48" fill="#000" fill-opacity=".32"/>
    <circle cx="50" cy="50" r="48" fill="${background}"/>`;
  return `${disc ? base : ""}<g transform="rotate(${rotation} 50 50)">
      <path fill="#000" opacity=".26" transform="translate(0 1.7)" fill-rule="evenodd" d="${path}"/>
      <path fill="${ink}" fill-rule="evenodd" d="${path}"/>
    </g>`;
}

export function outcomeBadgeShape(badge: OutcomeBadge, onRight: boolean, onTop: boolean) {
  const x = onRight ? 61.75 : 75.5;
  const y = onTop ? -0.75 : -14.5;
  return `<svg x="${x}" y="${y}" width="39" height="39" viewBox="0 0 100 100" overflow="visible">${art(badge)}</svg>`;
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
  const screens = badges.map(({ square }) => (orientation === "white" ? square : 63 - square));
  return (
    <svg
      className="cb-game-outcomes"
      viewBox="0 0 800 800"
      aria-label={badges.map(describe).join(" · ")}
      role="img"
    >
      {badges.map((badge, index) => {
        const screen = screens[index];
        const col = screen % 8;
        const row = 7 - Math.floor(screen / 8);
        const cx = col === 7 ? 81.25 : 95;
        const cy = row === 0 ? 18.75 : 5;
        const label = describe(badge).split(" · ").at(-1)!;
        const width = Math.min(190, 34 + label.length * 12);
        const neighbor = screens.find((s) => s !== screen && s >> 3 === screen >> 3);
        const tuck =
          col === 7 ||
          (col === 6 && width > 180) ||
          (neighbor !== undefined && neighbor > screen && col > 0 && width > 150);
        const captionX = tuck ? 100 - width / 2 : cx;
        const style = {
          "--dx": `${cx - 50}px`,
          "--dy": `${cy + 1 - 62.5}px`,
          "--fold": tuck ? `${width / 2}px` : "0px",
          color: ART[badge.kind].background,
        } as CSSProperties;
        return (
          <g
            key={positionKey + badge.color + badge.kind}
            transform={`translate(${col * 100} ${row * 100})`}
            data-outcome={badge.kind}
            style={style}
          >
            <title>{describe(badge)}</title>
            <rect
              className="cb-outcome-square"
              width="100"
              height="100"
              fill="currentColor"
              fillOpacity=".8"
            />
            <g transform={`translate(${cx} ${cy})`}>
              <circle className="cb-outcome-disc" r="18.75" fill="currentColor" />
            </g>
            <g transform="translate(50 62.5)">
              <g className="cb-outcome-symbol">
                <g
                  transform="scale(.7) translate(-50 -50)"
                  dangerouslySetInnerHTML={{ __html: art(badge, false) }}
                />
              </g>
            </g>
            <g transform={`translate(${captionX} ${row === 0 ? 18.18 : cy})`}>
              <g className="cb-outcome-caption" aria-hidden="true">
                <rect
                  x={-width / 2}
                  y="-18.18"
                  width={width}
                  height="36.36"
                  rx="18.18"
                  fill="white"
                />
                <text
                  y="7.5"
                  fontSize={Math.min(21.8, ((width - 22) * 1.55) / label.length)}
                  fontWeight="700"
                  textAnchor="middle"
                  fill="currentColor"
                  fontFamily="-apple-system, system-ui, Segoe UI, Helvetica, Arial, sans-serif"
                >
                  {label}
                </text>
              </g>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
