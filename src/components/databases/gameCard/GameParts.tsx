import { Text, Tooltip } from "@mantine/core";
import {
  IconEqual,
  IconHourglass,
  IconMinus,
  IconPlus,
  IconSun,
  IconUser,
} from "@tabler/icons-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { commands, type NormalizedGame } from "@/bindings";
import { useAvatar } from "@/utils/accounts/avatars";
import {
  finalPosition,
  moveCount,
  parseTimeControl,
  resultFor,
  scoreOf,
  type Speed,
} from "@/utils/gameDisplay";
import classes from "./GameParts.module.css";

/** chess.com's pace icons (24x24, currentColor), as Luka sent them. */
const PACE_PATHS: Partial<Record<Speed, string>> = {
  blitz:
    "m5.77 15c-1.03 0-1.37-.4-1.2-1.4l1.53-10.2c.17-1 .63-1.4 1.67-1.4h5.8c1.03 0 1.33.4 1.07 1.37l-3.23 11.63zm13.06-6c1.03 0 1.2.33.57 1.13l-9.67 12.73c-1.23 1.63-1.6 1.47-1.27-.57l2.2-13.3zm0 0",
  rapid:
    "m11.97 14.63c-.9 0-1.87-.73-1.5-2.23l1.03-4.4h1l1.03 4.37c.37 1.53-.63 2.27-1.57 2.27zm.03 7.87c-5.23 0-9.5-4.27-9.5-9.5s4.27-9.5 9.5-9.5 9.5 4.27 9.5 9.5-4.27 9.5-9.5 9.5zm0-3c4 0 6.5-2.5 6.5-6.5s-2.5-6.5-6.5-6.5-6.5 2.5-6.5 6.5 2.5 6.5 6.5 6.5zm-1.5-14.27v-4.23h3v4.23zm5-3.23h-7c0-1.7.43-2 3.5-2s3.5.3 3.5 2zm0 0",
  bullet:
    "m7.17 15.3 1.43 1.47-8.27 6.9zm-6.87 2.3 4.5-6 .9 2zm10.47-7.5c3.47-3.6 5.93-5.2 8.7-6.4-2.4 0-5.3.37-9.8 4.6.03.5.7 1.47 1.1 1.8zm11.06-7.93s.23 1.1.23 2.77c0 2.67-.67 6.83-4.17 10.33l-2.17 2.17c-.67.67-1.33.6-2.13.27l-7.47 6.3 9.8-12.17-5.23 4.03c-.43-.4-.93-.83-1.33-1.23-1.73-1.7-4.13-5-2.77-6.37l2.2-2.13c3.53-3.5 7.63-4.2 10.3-4.2 1.63 0 2.73.23 2.73.23zm0 0",
};

function PaceIcon({ speed }: { speed: Speed }) {
  const path = PACE_PATHS[speed];
  if (path) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={20}
        height={20}
        fill="currentColor"
        className={classes[speed]}
      >
        <path d={path} />
      </svg>
    );
  }
  const Icon = speed === "daily" ? IconSun : IconHourglass;
  return <Icon size={20} stroke={2.2} className={classes[speed]} />;
}

/** Pace icon over the time control, chess.com-style. */
export function TimeControl({ tc }: { tc: string | null | undefined }) {
  const { t } = useTranslation();
  const info = parseTimeControl(tc);
  if (!info) return <div className={classes.timeControl} />;
  return (
    <Tooltip label={t(`Databases.Speed.${info.speed}`)}>
      <div className={classes.timeControl}>
        <PaceIcon speed={info.speed} />
        <span>
          {info.days
            ? info.days === 1
              ? t("TimeControl.OneDay")
              : t("TimeControl.Days", { n: info.days })
            : info.label.replace(" + ", "+")}
        </span>
      </div>
    </Tooltip>
  );
}

/** Avatar (chess.com picture or a silhouette), side square, bold nick and (rating). */
export function PlayerLine({
  name,
  rating,
  color,
  chessCom = false,
}: {
  name: string;
  rating: number | null | undefined;
  color: "white" | "black";
  chessCom?: boolean;
}) {
  const { t } = useTranslation();
  const avatar = useAvatar(name, chessCom);
  return (
    <div className={classes.player}>
      {avatar ? (
        <img src={avatar} alt="" className={classes.avatar} draggable={false} />
      ) : (
        <span className={classes.avatar}>
          <IconUser size="0.85rem" stroke={2.2} />
        </span>
      )}
      <span
        className={`${classes.side} ${color === "white" ? classes.sideWhite : classes.sideBlack}`}
        title={color === "white" ? t("Fen.White") : t("Fen.Black")}
      />
      <Text span size="sm" fw={700} className={classes.name}>
        {name || "?"}
      </Text>
      {!!rating && (
        <Text span size="sm" c="dimmed" className={classes.rating}>
          ({rating})
        </Text>
      )}
    </div>
  );
}

/** Points per player (aligned with the two player lines) and the owner's result chip. */
export function ResultCell({
  game,
  owner,
}: {
  game: Pick<NormalizedGame, "white" | "black" | "result">;
  owner?: string | null;
}) {
  const { t } = useTranslation();
  const score = scoreOf(game.result);
  const r = resultFor(game, owner);
  const Icon = r === "win" ? IconPlus : r === "loss" ? IconMinus : IconEqual;
  return (
    <div className={classes.result}>
      <div className={classes.score}>
        <span>{score?.white ?? "–"}</span>
        <span>{score?.black ?? "–"}</span>
      </div>
      {r ? (
        <Tooltip label={t(`Databases.Result.${r}`)}>
          <span className={`${classes.chip} ${classes[r]}`}>
            <Icon size={14} stroke={3} />
          </span>
        </Tooltip>
      ) : (
        <span className={classes.chipPlaceholder} />
      )}
    </div>
  );
}

/** "Nov 29, 2026" (month, day, year in the app language) from "2026.11.29". */
export function formatGameDate(date: string | null | undefined, locale: string): string {
  const m = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(date ?? "");
  if (!m) return date ?? "";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

export function GameDate({ date }: { date: string | null | undefined }) {
  const { i18n } = useTranslation();
  return (
    <Text size="sm" c="dimmed" className={classes.date}>
      {formatGameDate(date, i18n.language || "en-US")}
    </Text>
  );
}

/** Final position, opening name and visible ending of a game (memoized, cached). */
export function useGameMeta(game: Pick<NormalizedGame, "id" | "fen" | "moves">) {
  const { fen, moves } = game;
  const final = useMemo(() => finalPosition({ fen, moves }), [fen, moves]);
  const { data: opening } = useSWR(
    final && final.openingFens.length > 0 ? ["opening", final.openingFens.join("|")] : null,
    async () => {
      const res = await commands.getOpeningFromFens(final!.openingFens);
      return res.status === "ok" ? res.data : null;
    },
    { revalidateOnFocus: false },
  );
  return { final, opening: opening ?? null };
}

/** Secondary line: opening, number of moves and the ending when the board shows it. */
export function GameFooter({
  opening,
  plies,
  ending,
  className,
}: {
  opening: string | null;
  plies: number | null | undefined;
  ending: string | null | undefined;
  className?: string;
}) {
  const { t } = useTranslation();
  const moves = moveCount(plies);
  const parts = [
    opening,
    moves !== null ? t("Databases.Moves", { count: moves }) : null,
    // "Insufficient material" -> Databases.Ending.InsufficientMaterial
    ending
      ? t(`Databases.Ending.${ending.replace(/ (\w)/g, (_, c: string) => c.toUpperCase())}`)
      : null,
  ].filter(Boolean);
  return (
    <Text size="xs" c="dimmed" className={`${classes.footer} ${className ?? ""}`} truncate>
      {parts.join(" · ")}
    </Text>
  );
}

const ROLE: Record<string, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

/** Static board thumbnail with the current piece set (no chessground instance). */
export function MiniBoard({
  fen,
  size = 96,
  flip = false,
  lastMove,
}: {
  fen: string;
  size?: number;
  /** Black at the bottom. */
  flip?: boolean;
  lastMove?: [string, string] | null;
}) {
  const squares = useMemo(() => {
    const out: { key: string; dark: boolean; piece: string | null }[] = [];
    fen
      .split(" ")[0]
      .split("/")
      .forEach((row, r) => {
        const cells = row.replace(/\d/g, (n) => " ".repeat(Number(n)));
        for (let f = 0; f < 8; f++) {
          const ch = cells[f] ?? " ";
          const color = ch === ch.toUpperCase() ? "white" : "black";
          out.push({
            key: `${"abcdefgh"[f]}${8 - r}`,
            dark: (r + f) % 2 === 1,
            piece: ch === " " ? null : `${color} ${ROLE[ch.toLowerCase()]}`,
          });
        }
      });
    return flip ? out.reverse() : out;
  }, [fen, flip]);
  return (
    <div className={classes.miniBoard} style={{ width: size, height: size }}>
      {squares.map((s) => (
        <div
          key={s.key}
          className={s.dark ? classes.dark : classes.light}
          data-moved={lastMove?.includes(s.key) || undefined}
        >
          {s.piece && <div className={`${classes.piece} ${s.piece}`} />}
        </div>
      ))}
    </div>
  );
}
