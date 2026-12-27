import { Tooltip, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { PositionHistory, Tally } from "@/bindings";
import { tallyGames, tallyScore, usualShare } from "@/utils/accounts/positionHistory";
import { positionReliability } from "@/utils/accounts/sample";
import { useShortDate } from "./useShortDate";
import css from "./prep.module.css";

const percent = (share: number) => Math.round(100 * share) + "%";
/** Rarely played moves stay behind a button. */
const SHOWN = 8;

/** Wins, draws and losses of the profile's player, in proportion. */
export function ResultBar({ tally }: { tally: Tally }) {
  const total = Math.max(1, tallyGames(tally));
  return (
    <div className={css.results}>
      {(
        [
          ["won", tally.wins],
          ["drawn", tally.draws],
          ["lost", tally.losses],
        ] as const
      ).map(
        ([kind, n]) =>
          n > 0 && (
            <span key={kind} className={css[kind]} style={{ width: percent(n / total) }}>
              {n / total >= 0.18 && Math.round((100 * n) / total)}
            </span>
          ),
      )}
    </div>
  );
}

/** The moves played in a position and how the profile's player did after each. */
export function MoveTable({
  history,
  onPick,
  onPoint,
}: {
  history: PositionHistory;
  onPick?: (san: string) => void;
  /** The move under the pointer or with the focus, or null. */
  onPoint?: (uci: string | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const [all, setAll] = useState(false);
  const date = useShortDate();
  const total = history.moves.reduce((sum, m) => sum + tallyGames(m.tally), 0);
  const rows = all ? history.moves : history.moves.slice(0, SHOWN);

  const details = (games: number, tally: Tally) => (
    <>
      {t("Prep.Table.Results", { won: tally.wins, drawn: tally.draws, lost: tally.losses })}
      <br />
      {t("Prep.Table.Observed", { n: games, total })}
      {positionReliability(total) !== "high" && (
        <>
          <br />
          {t("Prep.Table.Estimate", { rate: percent(usualShare(history, games)) })}
        </>
      )}
      <br />
      {t("Prep.Table.Last", { date: date(tally.last) })}
      {tally.seconds !== null && (
        <>
          <br />
          {t("Prep.Table.Time", {
            n: tally.seconds.toLocaleString(i18n.language, { maximumFractionDigits: 1 }),
          })}
        </>
      )}
    </>
  );

  return (
    <div onMouseLeave={() => onPoint?.(null)}>
      <table className={css.table}>
        <thead>
          <tr>
            <th style={{ width: "17%" }}>{t("Prep.Table.Move")}</th>
            <th className={css.right} style={{ width: "19%" }}>
              {t("Common.Games")}
            </th>
            <th>{t("Prep.Table.ResultsTitle")}</th>
            <Tooltip label={t("Prep.Table.ScoreHint")} multiline maw={260}>
              <th className={css.right} style={{ width: "17%" }}>
                {t("Prep.Table.Score")}
              </th>
            </Tooltip>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ san, uci, tally }) => {
            const games = tallyGames(tally);
            return (
              <tr
                key={uci}
                className={onPick && css.row}
                onMouseEnter={() => onPoint?.(uci)}
                onClick={() => onPick?.(san)}
              >
                <td>
                  {onPick ? (
                    <UnstyledButton
                      className={css.san}
                      aria-label={t("Prep.Table.Play", { san, n: games, total })}
                      onFocus={(e) => e.currentTarget.matches(":focus-visible") && onPoint?.(uci)}
                      onBlur={() => onPoint?.(null)}
                    >
                      {san}
                    </UnstyledButton>
                  ) : (
                    <b className={css.san}>{san}</b>
                  )}
                </td>
                <td className={css.right}>
                  <b>{percent(games / total)}</b> <span className={css.quiet}>{games}</span>
                </td>
                <td>
                  <Tooltip label={details(games, tally)} openDelay={200} multiline maw={300}>
                    <div>
                      <ResultBar tally={tally} />
                    </div>
                  </Tooltip>
                </td>
                <td className={css.right}>
                  <b>{percent(tallyScore(tally))}</b>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {history.moves.length > SHOWN && (
        <UnstyledButton className={css.chip} mt={4} onClick={() => setAll(!all)}>
          <span className={css.quiet}>
            {all ? t("Prep.Table.Less") : t("Prep.Table.More", { n: history.moves.length - SHOWN })}
          </span>
        </UnstyledButton>
      )}
    </div>
  );
}
