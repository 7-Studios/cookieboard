import layout from "@/components/boards/BoardFrame.module.css";
import { Button } from "@mantine/core";
import { IconArrowRight } from "@tabler/icons-react";
import type { NormalMove } from "chessops";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { BoardPanel, PanelContent, PanelScroll } from "@/components/boards/BoardPanel";
import { afterMove, isBest, lineSteps } from "@/utils/accounts/practiceLines";
import { type OpeningLine, type Score } from "@/utils/accounts/warmup";
import type { LocalEngine } from "@/utils/engines";
import { checkAnswer } from "./checkAnswer";
import { playMoveSound } from "@/utils/sound";
import css from "./Warmup.module.css";
import { WarmupBoard } from "./WarmupBoard";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const REPLY_MS = 500;
/** The line's own move is played for the player after another one. */
const CORRECT_MS = { good: 1400, wrong: 2000 };
const LINE_END_MS = 1000;

/** The player's usual openings, move by move; no new one starts once the stage is over. */
export function WarmupOpenings({
  engine,
  lines,
  started,
  seconds,
  onDone,
  children,
}: {
  engine: LocalEngine | null;
  lines: OpeningLine[];
  started: number;
  seconds: number;
  onDone: (score: Score) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [at, setAt] = useState({ line: 0, ply: 0 });
  const [score, setScore] = useState<Score>({ right: 0, total: 0 });
  /** Another move than the line's, on the board until the line goes on. */
  const [checking, setChecking] = useState(false);
  const [other, setOther] = useState<{
    san: string;
    good: boolean;
    unverified: boolean;
    excellent: boolean;
    best?: string;
  } | null>(null);
  const line = lines[at.line];
  const steps = useMemo(
    () =>
      lineSteps(
        START,
        line.moves.map((m) => m.uci),
      ),
    [line],
  );
  const mine = (at.ply % 2 === 0) === (line.color === "white");
  const over = at.ply >= steps.length;
  const step = steps[at.ply];

  useEffect(() => {
    const advance = () => {
      playMoveSound(step.san, { live: true });
      setOther(null);
      setAt((a) => ({ ...a, ply: a.ply + 1 }));
    };
    if (over) {
      const timer = setTimeout(() => {
        const more = at.line + 1 < lines.length && Date.now() - started < seconds * 1000;
        if (more) setAt({ line: at.line + 1, ply: 0 });
        else onDone(score);
      }, LINE_END_MS);
      return () => clearTimeout(timer);
    }
    if (mine && !other) return;
    const wait = other?.best ? 2700 : other ? CORRECT_MS[other.good ? "good" : "wrong"] : REPLY_MS;
    const timer = setTimeout(advance, wait);
    return () => clearTimeout(timer);
    // `onDone` changes with every tick of the session's clock, which must not restart the wait.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, over, mine, other, step, lines, score, started, seconds]);

  const fen = steps[at.ply - 1]?.fen ?? START;
  const play = async (move: NormalMove) => {
    if (checking || other || over || !mine) return;
    const { uci, good, evaluation } = line.moves[at.ply];
    const expected = isBest(fen, move, uci);
    const played = afterMove(fen, move);
    if (!played) return;
    const familiar = expected || good.some((m) => isBest(fen, move, m));
    let verdict;
    if (!expected && evaluation) {
      setChecking(true);
      verdict = await checkAnswer(
        engine,
        { ...evaluation, fen, color: line.color, level: "opening" },
        played,
      );
      setChecking(false);
    }
    const right = familiar || verdict === "excellent" || verdict === "best";
    const unverified = !right && (!evaluation || verdict === "unverified");
    if (!unverified) setScore((s) => ({ right: s.right + (right ? 1 : 0), total: s.total + 1 }));
    if (expected) {
      playMoveSound(step.san, { live: true });
      setAt({ ...at, ply: at.ply + 1 });
    } else
      setOther({
        san: played.san,
        good: right,
        unverified,
        excellent: verdict === "excellent",
        best:
          verdict === "excellent" && evaluation?.bestSan !== step.san
            ? evaluation?.bestSan
            : undefined,
      });
  };

  return (
    <div className={css.layout}>
      <div className={layout.stage}>
        <WarmupBoard
          key={`${at.line}:${other ? "other" : "line"}`}
          fen={fen}
          orientation={line.color}
          last={steps[at.ply - 1]?.uci ?? null}
          answer={other ? step.uci : null}
          checking={checking}
          active={mine && !over && !other && !checking}
          onMove={play}
        />
      </div>
      <BoardPanel>
        <PanelContent only>
          <PanelScroll>
            {children}
            <div
              className={css.task}
              data-result={
                other && !other.unverified ? (other.good ? "right" : "wrong") : undefined
              }
              aria-live="polite"
            >
              <strong>
                {other
                  ? other.unverified
                    ? t("Warmup.Unverified")
                    : t(
                        other.excellent
                          ? "Warmup.Excellent"
                          : other.good
                            ? "Warmup.Opening.AlsoGood"
                            : "Warmup.Opening.Other",
                        {
                          move: other.san,
                        },
                      )
                  : (line.name ?? t("Warmup.Stage.opening"))}
              </strong>
              <span>
                {other
                  ? [
                      other.best && t("Warmup.Answer", { move: other.best }),
                      t("Warmup.Opening.Usual", { move: step.san }),
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : t(line.color === "white" ? "Warmup.Opening.White" : "Warmup.Opening.Black")}
              </span>
            </div>
            <div className={css.moves}>
              {steps.slice(0, at.ply).map((s, i) => (
                <span key={i}>{i % 2 === 0 ? `${i / 2 + 1}. ${s.san}` : s.san}</span>
              ))}
            </div>
          </PanelScroll>
        </PanelContent>
        <Button
          variant="subtle"
          color="gray"
          size="md"
          radius="xl"
          rightSection={<IconArrowRight size={18} />}
          disabled={checking}
          onClick={() => onDone(score)}
        >
          {t("Warmup.Opening.Finish")}
        </Button>
      </BoardPanel>
    </div>
  );
}
