import { Text, Tooltip } from "@mantine/core";
import {
  IconBolt,
  IconCalendar,
  IconClock,
  IconHourglass,
  IconRocket,
  IconUser,
} from "@tabler/icons-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { commands, type NormalizedGame } from "@/bindings";
import {
  finalPosition,
  moveCount,
  parseTimeControl,
  resultFor,
  scoreOf,
  type Speed,
} from "@/utils/gameDisplay";
import classes from "./GameParts.module.css";

const SPEED_ICON: Record<Speed, typeof IconBolt> = {
  bullet: IconRocket,
  blitz: IconBolt,
  rapid: IconClock,
  classical: IconHourglass,
  daily: IconCalendar,
};

/** Pace icon (bullet, blitz, rapid…) over the time control, chess.com-style. */
export function TimeControl({ tc }: { tc: string | null | undefined }) {
  const { t } = useTranslation();
  const info = parseTimeControl(tc);
  if (!info) return <div className={classes.timeControl} />;
  const Icon = SPEED_ICON[info.speed];
  return (
    <Tooltip label={t(`Databases.Speed.${info.speed}`)}>
      <div className={classes.timeControl}>
        <Icon size="1.25rem" className={classes[info.speed]} stroke={2} />
        <span>{info.label}</span>
      </div>
    </Tooltip>
  );
}

/** Generic avatar, a square of the side's color, bold nick and (rating). */
export function PlayerLine({
  name,
  rating,
  color,
}: {
  name: string;
  rating: number | null | undefined;
  color: "white" | "black";
}) {
  return (
    <div className={classes.player}>
      <span className={classes.avatar}>
        <IconUser size="0.9rem" stroke={2.2} />
      </span>
      <span
        className={`${classes.side} ${color === "white" ? classes.sideWhite : classes.sideBlack}`}
      />
      <Text span size="sm" fw={700} className={classes.name}>
        {name || "?"}
      </Text>
      {!!rating && (
        <Text span size="sm" c="dimmed">
          ({rating})
        </Text>
      )}
    </div>
  );
}

/** "1 / 0" per player and a +/−/= badge for the account owner. */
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
  return (
    <div className={classes.result}>
      <div className={classes.score}>
        <span>{score?.white ?? "–"}</span>
        <span>{score?.black ?? "–"}</span>
      </div>
      {r && (
        <Tooltip label={t(`Databases.Result.${r}`)}>
          <span className={`${classes.badge} ${classes[r]}`}>
            {r === "win" ? "+" : r === "loss" ? "−" : "="}
          </span>
        </Tooltip>
      )}
    </div>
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

/** Footer: opening, number of moves and the ending when the board shows it. */
export function GameFooter({
  opening,
  plies,
  ending,
}: {
  opening: string | null;
  plies: number | null | undefined;
  ending: string | null | undefined;
}) {
  const { t } = useTranslation();
  const moves = moveCount(plies);
  const parts = [
    opening,
    moves !== null ? t("Databases.Moves", { count: moves }) : null,
    ending ? t(`Databases.Ending.${ending.replace(/ /g, "")}`) : null,
  ].filter(Boolean);
  return (
    <Text size="xs" c="dimmed" className={classes.footer} truncate>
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
export function MiniBoard({ fen, size = 88 }: { fen: string; size?: number }) {
  const squares = useMemo(() => {
    const rows = fen.split(" ")[0].split("/");
    const out: { key: string; dark: boolean; piece: string | null }[] = [];
    rows.forEach((row, r) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) {
          for (let i = 0; i < Number(ch); i++, f++)
            out.push({ key: `${r}${f}`, dark: (r + f) % 2 === 1, piece: null });
        } else {
          const color = ch === ch.toUpperCase() ? "white" : "black";
          out.push({
            key: `${r}${f}`,
            dark: (r + f) % 2 === 1,
            piece: `${color} ${ROLE[ch.toLowerCase()]}`,
          });
          f++;
        }
      }
    });
    return out;
  }, [fen]);
  return (
    <div className={classes.miniBoard} style={{ width: size, height: size }}>
      {squares.map((s) => (
        <div key={s.key} className={s.dark ? classes.dark : classes.light}>
          {s.piece && <div className={`${classes.piece} ${s.piece}`} />}
        </div>
      ))}
    </div>
  );
}
