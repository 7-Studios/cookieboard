import {
  ActionIcon,
  Button,
  Collapse,
  Group,
  Paper,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import {
  IconArrowBackUp,
  IconArrowRight,
  IconArrowsSplit2,
  IconBulb,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconInfoCircle,
  IconStarFilled,
} from "@tabler/icons-react";
import type { CSSProperties, ReactNode } from "react";
import { useAtom, useSetAtom } from "jotai";
import { useContext, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWRImmutable from "swr/immutable";
import { useStore } from "zustand";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { CLASSIFICATION_COLORS } from "@/components/icons/classification/glyphs";
import { getOpening, getVariationLine } from "@/utils/chess";
import { ARROW_COLORS } from "@/chessground/arrows";
import { linePreviewAtom, tacticPreviewAtom } from "@/state/tacticPreview";
import type { BestMoves } from "@/bindings";
import { linePositions } from "@/utils/reports/linePositions";
import { missedTactic } from "@/utils/reports/tactics";
import { describeTactic, explainMove, moveLabel } from "@/utils/reports/coach";
import type { GameReport } from "@/utils/reports/format";
import { formatScore } from "@/utils/score";
import classes from "./report.module.css";

const BEST_COLOR = CLASSIFICATION_COLORS.best;

const tint = (color: string, amount: number) =>
  `color-mix(in srgb, ${color} ${amount}%, transparent)`;

/** Colors every whole-word occurrence of `san` in an explanation. */
export function highlightMove(
  text: string,
  san: string | null | undefined,
  color: string,
): ReactNode {
  if (!san) return text;
  const parts: ReactNode[] = [];
  let from = 0;
  let at = text.indexOf(san);
  while (at >= 0) {
    const before = text[at - 1];
    const after = text[at + san.length];
    if ((!before || !/\w/.test(before)) && (!after || !/\w/.test(after))) {
      parts.push(text.slice(from, at));
      parts.push(
        <Text key={at} span inherit fw={700} c={color}>
          {san}
        </Text>,
      );
      from = at + san.length;
    }
    at = text.indexOf(san, at + san.length);
  }
  parts.push(text.slice(from));
  return parts;
}

type LineCell = { san: string; index: number } | null;

/** Groups a line into numbered rows of a White move and a Black move. */
function lineRows(sans: string[], number: number, whiteFirst: boolean) {
  const cells: LineCell[] = whiteFirst ? [] : [null];
  sans.forEach((san, index) => cells.push({ san, index }));
  const rows: { number: number; white: LineCell; black: LineCell }[] = [];
  for (let i = 0; i < cells.length; i += 2) {
    rows.push({ number: number + i / 2, white: cells[i], black: cells[i + 1] ?? null });
  }
  return rows;
}

function LineCard({
  icon,
  label,
  score,
  color,
  sans,
  number,
  whiteFirst,
  highlight,
  dimmed = -1,
  accent = false,
  onHover,
}: {
  icon: ReactNode;
  label: string;
  score: string;
  color: string;
  sans: string[];
  number: number;
  whiteFirst: boolean;
  highlight: number;
  dimmed?: number;
  accent?: boolean;
  /** Index of the hovered move, or null when the pointer leaves it. */
  onHover?: (index: number | null) => void;
}) {
  // The card works as one block: the preview stays on the last hovered move while the
  // pointer crosses the gaps between moves, and only ends when it leaves the card.
  const [hovered, setHovered] = useState<number | null>(null);
  const cell = (value: LineCell) =>
    value ? (
      <span
        className={classes.lineMove}
        data-highlight={value.index === highlight || undefined}
        data-dimmed={value.index === dimmed || undefined}
        data-hoverable={onHover ? true : undefined}
        data-hovered={value.index === hovered || undefined}
        onMouseEnter={
          onHover &&
          (() => {
            setHovered(value.index);
            onHover(value.index);
          })
        }
      >
        {value.san}
      </span>
    ) : (
      <span className={classes.lineMove} data-dimmed>
        …
      </span>
    );
  return (
    <div
      className={classes.lineCard}
      data-accent={accent || undefined}
      onMouseLeave={
        onHover &&
        (() => {
          setHovered(null);
          onHover(null);
        })
      }
      style={{ "--line-color": color } as CSSProperties}
    >
      <Group justify="space-between" wrap="nowrap" gap="xs" mb={8}>
        <Group gap={8} wrap="nowrap" miw={0}>
          {icon}
          <Text size="sm" fw={600} c="var(--cb-text-secondary)" truncate>
            {label}
          </Text>
        </Group>
        <span className={classes.scorePill}>{score}</span>
      </Group>
      <div className={classes.lineGrid}>
        {lineRows(sans, number, whiteFirst).map((row) => (
          <div key={row.number} className={classes.lineRow}>
            <span className={classes.lineNumber}>{row.number}.</span>
            {cell(row.white)}
            {row.black ? cell(row.black) : <span />}
          </div>
        ))}
      </div>
    </div>
  );
}

export function MoveCoach({ report }: { report: GameReport }) {
  const { t } = useTranslation();
  const store = useContext(TreeStateContext)!;
  const root = useStore(store, (s) => s.root);
  const position = useStore(store, (s) => s.position);
  const fen = useStore(store, (s) => s.currentNode().fen);
  const goToMove = useStore(store, (s) => s.goToMove);
  const ply = position.length;
  const move = report.classified[ply - 1];
  const onLine = position.every((index) => index === 0) && move?.fenAfter === fen;
  const [preview, setPreview] = useAtom(tacticPreviewAtom);
  const setLinePreview = useSetAtom(linePreviewAtom);
  // A hovered line move is previewed on the main board until the pointer leaves it.
  useEffect(() => () => setLinePreview(null), [move, setLinePreview]);
  const [linesOpen, setLinesOpen] = useLocalStorage({
    key: "coach-lines-open",
    defaultValue: true,
  });
  const tactic = useMemo(() => (onLine && move ? missedTactic(move) : null), [move, onLine]);
  const showing = !!tactic && preview?.move === move;
  useEffect(() => {
    if (!showing) return;
    const clear = () => setPreview((current) => (current?.move === move ? null : current));
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") clear();
    };
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      clear();
    };
  }, [showing, move, setPreview]);
  const { data: opening } = useSWRImmutable(
    onLine && move?.classification === "book"
      ? ["opening", root.fen, ...getVariationLine(root, position)]
      : null,
    () => getOpening(root, position),
  );
  const jump = (n: number) => goToMove(Array(n).fill(0), { sound: true });
  if (!onLine || !move?.classification) {
    const branch = position.findIndex((index) => index !== 0);
    return (
      <Paper withBorder p="sm">
        <Group justify="space-between" gap="xs">
          <Text size="sm">{ply === 0 ? t("Coach.StartHint") : t("Coach.OffLine")}</Text>
          <Button
            size="compact-sm"
            variant="light"
            onClick={() => jump(branch >= 0 ? branch + 1 : 1)}
            disabled={!report.classified.length}
          >
            {ply === 0 ? t("Coach.Start") : t("Coach.Return")}
          </Button>
        </Group>
      </Paper>
    );
  }
  const category = move.classification;
  const color = showing ? ARROW_COLORS.orange : CLASSIFICATION_COLORS[category];
  const [first, second] = report.analysis[ply - 1]?.best ?? [];
  const response = report.analysis[ply]?.best[0];
  const playedBest = move.bestSan === move.san;
  const number = Number(move.fenBefore.split(" ")[5]) || Math.ceil(move.halfMoves / 2);
  const whiteFirst = move.color === "white";
  const tone = CLASSIFICATION_COLORS[category];
  const other = playedBest
    ? second?.sanMoves.length
      ? { line: second, sans: second.sanMoves.slice(0, 6), highlight: 0, dimmed: -1 }
      : null
    : response
      ? {
          line: response,
          sans: [move.san, ...response.sanMoves.slice(0, 6)],
          highlight: 1,
          dimmed: 0,
        }
      : null;
  const hoverLine = (sans: string[], score: BestMoves["score"]) => {
    const positions = linePositions(move.fenBefore, sans);
    return (index: number | null) => {
      const at = index === null ? undefined : positions[index];
      setLinePreview(at ? { move, ...at, score } : null);
    };
  };
  const hasWin = !showing && move.winBefore !== null && move.winAfter !== null;
  const hasLines = !!first?.sanMoves.length || !!other;
  return (
    <Paper
      withBorder
      p="md"
      radius="lg"
      className={classes.coach}
      style={{ borderInlineStartColor: color }}
    >
      <Stack gap="sm">
        <Group justify="space-between" wrap="nowrap" gap="xs">
          <Group gap={8} aria-live="polite" wrap="nowrap" miw={0}>
            {!showing && <ClassificationIcon classification={category} size={24} title={false} />}
            <Text fw={700} size="lg" style={{ whiteSpace: "nowrap" }}>
              {moveLabel(move, showing ? (move.bestSan ?? move.san) : move.san)}
            </Text>
            <span className={classes.badge} style={{ color, backgroundColor: tint(color, 16) }}>
              {showing ? t("Coach.TopLine") : t(`Classification.${category}`)}
            </span>
          </Group>
          <Group gap={6} wrap="nowrap">
            <ActionIcon
              variant="default"
              size="lg"
              radius="md"
              aria-label={t("Coach.Previous")}
              onClick={() => jump(ply - 1)}
            >
              <IconChevronLeft size={17} />
            </ActionIcon>
            <ActionIcon
              variant="default"
              size="lg"
              radius="md"
              disabled={ply >= report.classified.length}
              aria-label={t("Coach.Next")}
              onClick={() => jump(ply + 1)}
            >
              <IconChevronRight size={17} />
            </ActionIcon>
          </Group>
        </Group>
        <Text size="md" lh={1.45}>
          {highlightMove(
            showing && move.bestSan
              ? describeTactic(tactic, move.bestSan, t)
              : explainMove(report, move, t, opening, tactic),
            playedBest ? null : move.bestSan,
            BEST_COLOR,
          )}
        </Text>
        {tactic && (
          <Button
            size="md"
            radius={16}
            leftSection={showing ? <IconArrowBackUp size={19} /> : <IconBulb size={19} />}
            color="orange"
            variant={showing ? "filled" : "light"}
            aria-pressed={showing}
            style={{ alignSelf: "flex-start" }}
            onClick={() => setPreview(showing ? null : { move, tactic })}
          >
            {showing ? t("Coach.Return") : t("Coach.Explain")}
          </Button>
        )}
        {hasWin && (
          <WinningChances before={move.winBefore!} after={move.winAfter!} white={whiteFirst} />
        )}
        {hasLines && (
          <div className={classes.linesSection}>
            <UnstyledButton
              className={classes.linesToggle}
              aria-expanded={linesOpen}
              onClick={() => setLinesOpen((open) => !open)}
            >
              <Group gap={10} wrap="nowrap">
                <IconArrowsSplit2 size={20} color={CLASSIFICATION_COLORS.book} />
                <Text fw={600}>{t("Coach.Details")}</Text>
              </Group>
              {linesOpen ? <IconChevronUp size={18} /> : <IconChevronDown size={18} />}
            </UnstyledButton>
            <Collapse expanded={linesOpen}>
              <div className={classes.lineCards} role="group" aria-label={t("Coach.Details")}>
                {first?.sanMoves.length ? (
                  <LineCard
                    key={`best-${ply}`}
                    accent
                    icon={<IconStarFilled size={18} color={BEST_COLOR} />}
                    label={t("Coach.TopLine")}
                    score={formatScore(first.score.value)}
                    color={BEST_COLOR}
                    sans={first.sanMoves.slice(0, 6)}
                    number={number}
                    whiteFirst={whiteFirst}
                    highlight={0}
                    onHover={hoverLine(first.sanMoves.slice(0, 6), first.score)}
                  />
                ) : null}
                {other && (
                  <LineCard
                    key={`other-${ply}`}
                    icon={
                      playedBest ? (
                        <IconArrowsSplit2 size={18} color="var(--cb-text-secondary)" />
                      ) : (
                        <IconArrowBackUp size={18} color={tone} />
                      )
                    }
                    label={
                      playedBest
                        ? t("Coach.Alternative")
                        : t("Coach.ReplyAfter", { move: move.san })
                    }
                    score={formatScore(other.line.score.value)}
                    color={playedBest ? "var(--cb-text-secondary)" : tone}
                    sans={other.sans}
                    number={number}
                    whiteFirst={whiteFirst}
                    highlight={other.highlight}
                    dimmed={other.dimmed}
                    onHover={hoverLine(other.sans, other.line.score)}
                  />
                )}
              </div>
            </Collapse>
          </div>
        )}
        <Group gap={6} wrap="nowrap">
          <IconInfoCircle size={16} color="var(--cb-text-muted)" style={{ flexShrink: 0 }} />
          <Text size="sm" c="dimmed">
            {t("Coach.Perspective")}
          </Text>
        </Group>
      </Stack>
    </Paper>
  );
}

function WinningChances({
  before,
  after,
  white,
}: {
  before: number;
  after: number;
  white: boolean;
}) {
  const { t } = useTranslation();
  const delta = after - before;
  const rounded = Math.round(delta * 10) / 10;
  const change =
    rounded < 0
      ? CLASSIFICATION_COLORS.miss
      : rounded > 0
        ? BEST_COLOR
        : "var(--cb-text-secondary)";
  // The bar is a White-vs-Black split (light = White, dark = Black), the same for
  // both colors, so a Black move never shows as an almost empty bar. The changed
  // slice sits on the border between the two sides.
  const clamp = (value: number) => Math.min(100, Math.max(0, value));
  const whiteBefore = clamp(white ? before : 100 - before);
  const whiteAfter = clamp(white ? after : 100 - after);
  const low = Math.min(whiteBefore, whiteAfter);
  const high = Math.max(whiteBefore, whiteAfter);
  const sign = rounded < 0 ? "−" : rounded > 0 ? "+" : "±";
  return (
    <div className={classes.winBox}>
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Text size="sm" c="var(--cb-text-secondary)">
          {white ? t("Coach.WhiteWin") : t("Coach.BlackWin")}
        </Text>
        <Group gap={10} wrap="nowrap">
          <Text fw={700} style={{ whiteSpace: "nowrap" }}>
            {before.toFixed(1)}%
          </Text>
          <IconArrowRight size={16} />
          <Text fw={700} style={{ whiteSpace: "nowrap" }}>
            {after.toFixed(1)}%
          </Text>
          <span
            className={classes.scorePill}
            style={{ color: change, backgroundColor: tint(change, 16) }}
          >
            {sign}
            {Math.abs(rounded).toFixed(1)} pp
          </span>
        </Group>
      </Group>
      <div
        className={classes.winBar}
        role="img"
        aria-label={`${before.toFixed(1)}% → ${after.toFixed(1)}%`}
      >
        <div className={classes.winFill} style={{ width: `${low}%` }} />
        {rounded !== 0 && (
          <div
            className={classes.winDelta}
            style={{
              left: `min(${low}%, calc(100% - 4px))`,
              width: `max(4px, ${high - low}%)`,
              backgroundColor: change,
            }}
          />
        )}
        <div
          className={classes.winMarker}
          style={{ left: `clamp(0px, calc(${whiteAfter}% - 1px), calc(100% - 2px))` }}
        />
      </div>
    </div>
  );
}
