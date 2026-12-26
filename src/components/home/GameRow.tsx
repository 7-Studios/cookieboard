import { ActionIcon, Button, Tooltip } from "@mantine/core";
import { IconCpu, IconStar, IconStarFilled } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { NormalizedGame } from "@/bindings";
import {
  formatGameDate,
  MiniBoard,
  PlayerLine,
  TimeControl,
  useGameMeta,
} from "@/components/databases/gameCard/GameParts";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { FAVORITE_YELLOW } from "@/utils/accounts/favorites";
import { moveCount, playedAt, resultFor, scoreOf } from "@/utils/gameDisplay";
import { nonZeroCounts, playerSide } from "@/utils/reports/counts";
import { useGameReportStats, useWinCurve } from "@/utils/reports/latest";
import { GameCurve } from "./GameCurve";
import classes from "./GameRow.module.css";

const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

/**
 * One game: final position, result and players, the winning chances through the
 * game (once analyzed), pace and time. The whole row opens the game,
 * and each error on the chart opens it at that move.
 */
export function GameRow({
  game,
  owner,
  dated,
  change,
  ending,
  favorite,
  onToggleFavorite,
  onOpen,
  onOpenAt,
  onAnalyze,
}: {
  game: NormalizedGame;
  owner: string | null;
  /** Show the date, for lists that are not grouped by day. */
  dated: boolean;
  /** Rating won or lost by the owner; unrated games have none. */
  change: number | null;
  /** How the game ended, when the site told it ("Resignation"). */
  ending: string | null;
  favorite: boolean;
  onToggleFavorite: () => void;
  onOpen: () => void;
  /** Opens the game at the position after `ply` half-moves. */
  onOpenAt: (ply: number) => void;
  onAnalyze: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { final, opening } = useGameMeta(game);
  const stats = useGameReportStats(game);
  const curve = useWinCurve(game, !!stats);
  const side = playerSide(game, owner);
  const result = resultFor(game, owner);
  const score = scoreOf(game.result);
  const chessCom = /chess.com/i.test(game.site);
  const how = (final?.ending ?? ending)?.replace(/ (\w)/g, (_, c: string) => c.toUpperCase());
  const moves = moveCount(game.ply_count);
  const at = playedAt(game);
  const counts = stats ? nonZeroCounts(stats[side ?? "white"].counts) : [];
  return (
    <article className={classes.row}>
      <MiniBoard
        fen={final?.fen ?? game.fen}
        lastMove={final?.lastMove}
        flip={side === "black"}
        size={120}
      />
      <div className={classes.info}>
        <div className={classes.headline} data-result={result ?? undefined}>
          {/* Its hit area covers the row (see the CSS). */}
          <button type="button" className={classes.open} onClick={onOpen}>
            {result ? t(`Games.Result.${result}`) : game.result.replace("1/2-1/2", "½-½")}
          </button>
          {how && <span>{t(`Games.Ending.${how}`)}</span>}
          {!!change && (
            <Tooltip label={t("Games.RatingChange")}>
              <b>{signed(change)}</b>
            </Tooltip>
          )}
        </div>
        {(["white", "black"] as const).map((color) => (
          <div key={color} className={classes.player}>
            <PlayerLine
              name={game[color]}
              rating={game[`${color}_elo`]}
              color={color}
              chessCom={chessCom}
            />
            {stats && (
              <Tooltip label={t("Board.Analysis.Accuracy")}>
                <span className={classes.accuracy}>{stats[color].accuracy.toFixed(1)}%</span>
              </Tooltip>
            )}
            <strong>{score?.[color] ?? "–"}</strong>
          </div>
        ))}
        <div className={classes.opening} title={opening ?? undefined}>
          {[opening, moves !== null && t("Databases.Moves", { count: moves })]
            .filter(Boolean)
            .join(", ")}
        </div>
      </div>
      <div className={classes.analysis}>
        {stats ? (
          <>
            <div className={classes.chart}>
              {curve && <GameCurve curve={curve} side={side} onOpenAt={onOpenAt} />}
            </div>
            <div className={classes.counts}>
              {counts.map(({ classification, count }) => (
                <Tooltip key={classification} label={t(`Classification.${classification}`)}>
                  <span>
                    <ClassificationIcon classification={classification} size={17} title={false} />
                    {count}
                  </span>
                </Tooltip>
              ))}
            </div>
          </>
        ) : stats === null ? (
          <div className={classes.missing}>
            <span>{t("Games.NotAnalyzed")}</span>
            <Button
              size="xs"
              variant="default"
              leftSection={<IconCpu size={16} />}
              onClick={onAnalyze}
            >
              {t("Board.Analysis.Analyze")}
            </Button>
          </div>
        ) : null}
      </div>
      <div className={classes.side}>
        <ActionIcon
          variant="subtle"
          color={favorite ? "yellow" : "gray"}
          aria-label={t(favorite ? "Databases.Favorites.Remove" : "Databases.Favorites.Add")}
          onClick={onToggleFavorite}
        >
          {favorite ? (
            <IconStarFilled size="1.15rem" color={FAVORITE_YELLOW} />
          ) : (
            <IconStar size="1.15rem" />
          )}
        </ActionIcon>
        <TimeControl tc={game.time_control} />
        <time>
          {dated || !game.time
            ? formatGameDate(game.date, i18n.language || "en-US")
            : at?.toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" })}
        </time>
      </div>
    </article>
  );
}
