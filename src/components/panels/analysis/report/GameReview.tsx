import { ActionIcon, Button, Group, Loader, Stack, Text } from "@mantine/core";
import {
  IconArrowRight,
  IconBulb,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconRefresh,
  IconX,
} from "@tabler/icons-react";
import type { Color } from "chessops";
import { useAtomValue, useSetAtom } from "jotai";
import { type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import type { BestMoves } from "@/bindings";
import { PanelScroll } from "@/components/boards/BoardPanel";
import EvalChart from "@/components/common/EvalChart";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { CLASSIFICATION_COLORS } from "@/components/icons/classification/glyphs";
import { sessionsAtom } from "@/state/atoms";
import { hideBestMoveAtom, linePreviewAtom } from "@/state/tacticPreview";
import { accountOrientation } from "@/utils/accountOrientation";
import { classificationKey } from "@/utils/classification/classify";
import { findMoveClassification } from "@/utils/classification/lookup";
import type { Classification, ClassifiedMove } from "@/utils/classification/types";
import { explainMove, moveLabel } from "@/utils/reports/coach";
import type { GameReport } from "@/utils/reports/format";
import { linePositions } from "@/utils/reports/linePositions";
import { reviewMistakes, scoreChange, sideScore, tryResult } from "@/utils/reports/mistakes";
import { formatScore } from "@/utils/score";
import classes from "./GameReview.module.css";
import { highlightMove, MoveCoach } from "./MoveCoach";

type View = "summary" | "mistakes" | "moves" | "report";

/**
 * The Review tab of an analyzed game: a short summary first, then the player's own
 * mistakes one by one, every move, or the full report (`full`).
 */
export function GameReview({ report, full }: { report: GameReport; full: ReactNode }) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const headers = useStore(store, (s) => s.headers);
  const goToMove = useStore(store, (s) => s.goToMove);
  const sessions = useAtomValue(sessionsAtom);
  const you = accountOrientation(headers.white, headers.black, sessions);
  const mistakes = useMemo(() => reviewMistakes(report, you), [report, you]);
  const [view, setView] = useState<View>("summary");
  const [index, setIndex] = useState(0);
  // Another game or another report starts over.
  const [shown, setShown] = useState(report.id);
  if (shown !== report.id) {
    setShown(report.id);
    setView("summary");
    setIndex(0);
  }

  const goToPly = (ply: number) => goToMove(Array(ply).fill(0), { sound: true });
  const openMistake = (at: number) => {
    setIndex(at);
    setView("mistakes");
    goToPly(mistakes[at].ply);
  };
  const summary = () => setView("summary");

  if (view === "mistakes" && mistakes[index]) {
    return (
      <MistakeView
        key={mistakes[index].ply}
        report={report}
        move={mistakes[index]}
        yours={you !== null}
        index={index}
        total={mistakes.length}
        onOpen={openMistake}
        onSummary={summary}
      />
    );
  }
  if (view === "moves" || view === "report") {
    return (
      <>
        <ReviewBar
          title={t(view === "moves" ? "Review.EveryMove" : "Review.FullReport")}
          onSummary={summary}
        />
        <PanelScroll>{view === "moves" ? <MoveCoach report={report} /> : full}</PanelScroll>
      </>
    );
  }

  const sides: Color[] = you === "black" ? ["black", "white"] : ["white", "black"];
  const result = (color: Color) => {
    if (headers.result === "1/2-1/2") return t("Review.Drew");
    if (headers.result === "1-0") return t(color === "white" ? "Review.Won" : "Review.Lost");
    if (headers.result === "0-1") return t(color === "black" ? "Review.Won" : "Review.Lost");
    return null;
  };

  return (
    <PanelScroll>
      <div className={classes.tiles}>
        {sides.map((color) => (
          <div key={color} className={classes.tile} data-you={color === you || undefined}>
            <span className={classes.accuracy} title={t("Board.Analysis.Accuracy")}>
              {report.summary[color].accuracy.toFixed(1)}
            </span>
            <div style={{ minWidth: 0 }}>
              <Text fw={600} truncate>
                {color === you
                  ? t("Review.You")
                  : headers[color] || t(color === "white" ? "Fen.White" : "Fen.Black")}
              </Text>
              <Text size="sm" c="dimmed" truncate>
                {[t(color === "white" ? "Fen.White" : "Fen.Black"), result(color)]
                  .filter(Boolean)
                  .join(", ")}
              </Text>
            </div>
          </div>
        ))}
      </div>
      <EvalChart
        compact
        isAnalysing={false}
        onJump={(ply) => {
          const at = mistakes.findIndex((m) => m.ply === ply);
          if (at >= 0) openMistake(at);
          else if (ply > 0) setView("moves");
        }}
      />
      {mistakes.length > 0 ? (
        <Button
          size="md"
          leftSection={<IconChevronRight size={18} />}
          onClick={() => openMistake(0)}
        >
          {mistakes.length === 1
            ? t(you ? "Review.MyMistake" : "Review.Mistake")
            : t(you ? "Review.MyMistakes" : "Review.Mistakes", { n: mistakes.length })}
        </Button>
      ) : (
        <Group gap="xs" justify="center" py={4}>
          <IconCheck size={18} color="var(--cb-success)" />
          <Text>{t(you ? "Review.NoMistakesYou" : "Review.NoMistakes")}</Text>
        </Group>
      )}
      <Group grow gap="xs">
        <Button
          variant="default"
          onClick={() => {
            setView("moves");
            goToPly(1);
          }}
        >
          {t("Review.EveryMove")}
        </Button>
        <Button variant="default" onClick={() => setView("report")}>
          {t("Review.FullReport")}
        </Button>
      </Group>
    </PanelScroll>
  );
}

function ReviewBar({
  title,
  onSummary,
  children,
}: {
  title: string;
  onSummary: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className={classes.bar}>
      <Button
        variant="subtle"
        color="gray"
        size="compact-md"
        leftSection={<IconChevronLeft size={16} />}
        style={{ justifySelf: "start" }}
        onClick={onSummary}
      >
        {t("Review.Summary")}
      </Button>
      <Text fw={600}>{title}</Text>
      <Group gap={6} wrap="nowrap" justify="end">
        {children}
      </Group>
    </div>
  );
}

function MistakeView({
  report,
  move,
  yours,
  index,
  total,
  onOpen,
  onSummary,
}: {
  report: GameReport;
  move: ClassifiedMove;
  yours: boolean;
  index: number;
  total: number;
  onOpen: (index: number) => void;
  onSummary: () => void;
}) {
  const { t } = useTranslation();
  const [trying, setTrying] = useState(false);
  const store = useContext(TreeStateContext)!;
  const goToMove = useStore(store, (s) => s.goToMove);
  const onMistake = useStore(store, (s) => s.currentNode().fen === move.fenAfter);

  const classification = move.classification as "mistake" | "miss" | "blunder";
  const titles: Record<typeof classification, string> = {
    mistake: t("Review.IsMistake", { move: moveLabel(move) }),
    miss: t("Review.IsMiss", { move: moveLabel(move) }),
    blunder: t("Review.IsBlunder", { move: moveLabel(move) }),
  };
  const color = CLASSIFICATION_COLORS[classification];
  const best = report.analysis[move.ply - 1]?.best[0];
  const reply = report.analysis[move.ply]?.best[0];
  const after = move.scoreAfter;
  const change = best && after ? scoreChange(best.score.value, after, move.color) : null;
  const last = index === total - 1;

  return (
    <>
      <ReviewBar title={t("Review.MistakeOf", { n: index + 1, total })} onSummary={onSummary}>
        <ActionIcon
          variant="default"
          size="lg"
          radius="xl"
          aria-label={t("Review.PreviousMistake")}
          disabled={index === 0}
          onClick={() => onOpen(index - 1)}
        >
          <IconChevronLeft size={17} />
        </ActionIcon>
        <ActionIcon
          variant="default"
          size="lg"
          radius="xl"
          aria-label={t("Review.NextMistake")}
          disabled={last}
          onClick={() => onOpen(index + 1)}
        >
          <IconChevronRight size={17} />
        </ActionIcon>
      </ReviewBar>
      {trying ? (
        <TryMove
          move={move}
          onStop={() => {
            setTrying(false);
            goToMove(Array(move.ply).fill(0));
          }}
        />
      ) : (
        <PanelScroll>
          <Group gap="sm" wrap="nowrap">
            <ClassificationIcon classification={classification} size={28} title={false} />
            <h2 className={classes.title}>{titles[classification]}</h2>
          </Group>
          <Text c="var(--cb-text-secondary)">
            {highlightMove(explainMove(report, move, t), move.bestSan, CLASSIFICATION_COLORS.best)}
          </Text>
          {best && after && (
            <div className={classes.advantage}>
              <Text span c="dimmed">
                {yours
                  ? t("Review.YourAdvantage")
                  : t(move.color === "white" ? "Review.WhiteAdvantage" : "Review.BlackAdvantage")}
              </Text>
              <Text span fw={600}>
                {sideScore(best.score.value, move.color)}
              </Text>
              <IconChevronRight size={15} color="var(--cb-text-secondary)" />
              <Text span fw={600}>
                {sideScore(after, move.color)}
              </Text>
              {change !== null && change < 0 && (
                <span className={classes.lost}>−{Math.abs(change).toFixed(1)}</span>
              )}
            </div>
          )}
          {best && best.sanMoves.length > 0 && (
            <InlineLine
              move={move}
              label={t("Review.Best", { move: best.sanMoves[0] })}
              color={CLASSIFICATION_COLORS.best}
              line={best}
              sans={best.sanMoves.slice(0, 7)}
            />
          )}
          {reply && reply.sanMoves.length > 0 && (
            <InlineLine
              move={move}
              label={t("Review.After", { move: move.san })}
              color={color}
              line={reply}
              sans={[move.san, ...reply.sanMoves.slice(0, 6)]}
              skip={1}
            />
          )}
          {!onMistake && (
            <Button
              variant="subtle"
              size="compact-md"
              leftSection={<IconArrowRight size={16} />}
              onClick={() => goToMove(Array(move.ply).fill(0))}
            >
              {t("Review.BackToMistake")}
            </Button>
          )}
        </PanelScroll>
      )}
      <Group grow gap="xs">
        {!trying && (
          <Button
            variant="default"
            leftSection={<IconRefresh size={17} />}
            onClick={() => {
              setTrying(true);
              goToMove(Array(move.ply - 1).fill(0));
            }}
          >
            {t("Review.Try")}
          </Button>
        )}
        <Button
          leftSection={last ? <IconCheck size={17} /> : <IconChevronRight size={17} />}
          onClick={() => (last ? onSummary() : onOpen(index + 1))}
        >
          {t(last ? "Review.Finish" : "Review.NextMistake")}
        </Button>
      </Group>
    </>
  );
}

/** The player looks for a better move on the board, from the position before the mistake. */
function TryMove({ move, onStop }: { move: ClassifiedMove; onStop: () => void }) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const position = useStore(store, (s) => s.position);
  const node = useStore(store, (s) => s.currentNode());
  const report = useStore(store, (s) => s.report);
  const goToMove = useStore(store, (s) => s.goToMove);
  const start = () => goToMove(Array(move.ply - 1).fill(0));

  const setHideBestMove = useSetAtom(hideBestMoveAtom);
  useEffect(() => {
    setHideBestMove(true);
    return () => setHideBestMove(false);
  }, [setHideBestMove]);

  const base = move.ply - 1;
  const inPlace = position.slice(0, base).every((i) => i === 0);
  const played = inPlace && position.length === base + 1 ? node.san : null;
  const live = played
    ? (findMoveClassification(report, node.halfMoves, node.fen)?.classification ?? null)
    : null;
  const pending = report.livePending === classificationKey(node.halfMoves, node.fen);
  // The engine starts one render after the move, so a move without an answer yet is
  // still being checked for a moment.
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (!played || pending || live) return;
    const timer = setTimeout(() => setSettled(node.fen), 600);
    return () => clearTimeout(timer);
  }, [played, pending, live, node.fen]);
  const result = played
    ? tryResult(move, played, live as Classification | null, pending || settled !== node.fen)
    : null;

  const away = !played && !(inPlace && position.length === base);
  const solved = result === "best" || result === "good";
  const messages = {
    best: t("Review.TryBest", { move: played }),
    good: t("Review.TryGood", { move: played, best: move.bestSan }),
    same: t("Review.TrySame", { move: played }),
    wrong: t("Review.TryWrong", { move: played }),
    checking: t("Review.TryChecking", { move: played }),
  };

  return (
    <Stack gap="sm">
      <Group gap="sm" wrap="nowrap">
        {result === "checking" ? (
          <Loader size={22} color="var(--cb-text-secondary)" />
        ) : solved ? (
          <IconCheck size={26} color="var(--cb-success)" />
        ) : result ? (
          <IconX size={26} color="var(--cb-error)" />
        ) : null}
        <h2 className={classes.title}>
          {result
            ? messages[result]
            : t(move.color === "white" ? "Review.TryWhite" : "Review.TryBlack")}
        </h2>
      </Group>
      {!result && <Text c="var(--cb-text-secondary)">{t("Review.TryHint")}</Text>}
      <Group gap="xs">
        {((result && result !== "checking" && !solved) || away) && (
          <Button variant="light" leftSection={<IconRefresh size={17} />} onClick={start}>
            {t("Train.Openings.TryAgain")}
          </Button>
        )}
        <Button
          variant="default"
          leftSection={solved ? <IconChevronLeft size={17} /> : <IconBulb size={17} />}
          onClick={onStop}
        >
          {t(solved ? "Review.BackToExplanation" : "Review.ShowAnswer")}
        </Button>
      </Group>
    </Stack>
  );
}

/** An engine line in running text; hovering a move shows its position on the board. */
function InlineLine({
  move,
  label,
  color,
  line,
  sans,
  skip = 0,
}: {
  move: ClassifiedMove;
  label: string;
  color: string;
  line: BestMoves;
  /** Moves from the position before `move`. */
  sans: string[];
  /** Moves at the start that are not written (the mistake itself). */
  skip?: number;
}) {
  const setPreview = useSetAtom(linePreviewAtom);
  const [hovered, setHovered] = useState<number | null>(null);
  useEffect(() => () => setPreview(null), [setPreview]);
  const positions = useMemo(() => linePositions(move.fenBefore, sans), [move.fenBefore, sans]);
  const hover = (index: number | null) => {
    setHovered(index);
    const at = index === null ? undefined : positions[index];
    setPreview(at ? { move, ...at, score: line.score } : null);
  };
  const first = Number(move.fenBefore.split(" ")[5]) || 1;
  const offset = move.color === "white" ? 0 : 1;
  return (
    <div className={classes.line} onMouseLeave={() => hover(null)}>
      <Group justify="space-between" wrap="nowrap">
        <Text fw={600} c={color}>
          {label}
        </Text>
        <Text fw={600} style={{ fontVariantNumeric: "tabular-nums" }}>
          {formatScore(line.score.value, 1)}
        </Text>
      </Group>
      <div className={classes.moves}>
        {sans.map((san, i) => {
          if (i < skip) return null;
          const white = (i + offset) % 2 === 0;
          const number = first + Math.floor((i + offset) / 2);
          return (
            <span key={i} style={{ whiteSpace: "nowrap" }}>
              {(white || i === skip) && (
                <span className={classes.number}>
                  {number}
                  {white ? "." : "..."}
                </span>
              )}
              <span
                className={classes.move}
                data-hovered={hovered === i || undefined}
                onMouseEnter={() => hover(i)}
              >
                {san}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
