import { Button, Popover } from "@mantine/core";
import { IconChartBar, IconEye } from "@tabler/icons-react";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { trainingSpoilersAtom } from "@/state/training";
import { tallyGames, tallyScore, usePositionHistory } from "@/utils/accounts/positionHistory";
import { positionReliability } from "@/utils/accounts/sample";
import { MoveTable } from "./MoveTable";
import { useShortDate } from "./useShortDate";
import css from "./prep.module.css";

const percent = (share: number) => Math.round(100 * share) + "%";

/**
 * What the opponent's games say about the position on the board. While the opponent is
 * thinking, their usual answers stay hidden until asked for.
 */
export function PositionInfo({
  memory,
  rivalWhite,
  fen,
  before,
  san,
}: {
  memory: string;
  rivalWhite: boolean;
  fen: string;
  /** The position before the last move, and that move. */
  before: string | null;
  san: string | null;
}) {
  const { t } = useTranslation();
  const date = useShortDate();
  const spoilers = useAtomValue(trainingSpoilersAtom);
  const [revealed, setRevealed] = useState<string | null>(null);
  const theirs = (fen.split(" ")[1] === "w") === rivalWhite;
  const { history, loading } = usePositionHistory(memory, fen, rivalWhite);
  const last = usePositionHistory(theirs ? null : memory, before ?? "", rivalWhite).history;

  const games = history ? tallyGames(history.tally) : 0;
  const level = positionReliability(games);
  const small = level === "low";
  // How usual the move the opponent has just played is.
  const choice = last?.moves.find((m) => m.san === san);
  const choices = last ? last.moves.reduce((sum, m) => sum + tallyGames(m.tally), 0) : 0;
  const note = () => {
    if (theirs) return t("Prep.Info.Thinking");
    if (choice && choices >= 5)
      return t("Prep.Info.Usual", { san, rate: percent(tallyGames(choice.tally) / choices) });
    if (choice) return t("Prep.Info.Seen", { san, n: tallyGames(choice.tally), total: choices });
    if (choices) return t("Prep.Info.New", { san });
    return null;
  };
  const hidden = theirs && !spoilers && revealed !== fen;

  return (
    <div className={css.position} style={{ opacity: loading ? 0.6 : 1 }}>
      <div>
        <div style={{ fontWeight: 600 }}>
          {games ? (
            <>
              <span className={css.dot} data-level={level} />
              {t(games === 1 ? "Prep.Info.GameOne" : "Prep.Info.Games", { n: games })}
              {small && <span className={css.quiet}> · {t("Prep.Sample.Small")}</span>}
            </>
          ) : (
            t(loading ? "Common.Loading" : "Prep.Info.Unknown")
          )}
        </div>
        <div className={css.quiet}>{note()}</div>
      </div>
      {games > 0 && (
        <Popover
          position="bottom-end"
          width={420}
          shadow="md"
          onOpen={() => theirs && setRevealed(fen)}
        >
          <Popover.Target>
            <Button
              variant="default"
              size="compact-md"
              leftSection={hidden ? <IconEye size={16} /> : <IconChartBar size={16} />}
            >
              {t(hidden ? "Prep.Info.Reveal" : "Prep.Info.Details")}
            </Button>
          </Popover.Target>
          <Popover.Dropdown>
            <div className={css.section}>
              <span className={css.quiet}>
                {t(theirs ? "Prep.Table.Theirs" : "Prep.Table.Against", { n: games })}
              </span>
              {history!.moves.length > 0 && <MoveTable key={fen} history={history!} />}
              <span className={css.quiet}>
                {t("Prep.Info.Score", { rate: percent(tallyScore(history!.tally)) })}{" "}
                {t("Prep.Table.Last", { date: date(history!.tally.last) })}
              </span>
            </div>
          </Popover.Dropdown>
        </Popover>
      )}
    </div>
  );
}
