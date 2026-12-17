import type { Key } from "@lichess-org/chessground/types";
import { Badge, Button, Modal, Text } from "@mantine/core";
import { IconArrowRight, IconBulb, IconCheck, IconExternalLink, IconX } from "@tabler/icons-react";
import { makeSquare, parseSquare, parseUci, type NormalMove } from "chessops";
import { normalizeMove } from "chessops/chess";
import { chessgroundDests } from "chessops/compat";
import { makeSan } from "chessops/san";
import { useAtomValue } from "jotai";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Chessground } from "@/chessground/Chessground";
import { ClassificationIcon } from "@/components/icons/classification/ClassificationIcon";
import { showCoordinatesAtom } from "@/state/atoms";
import { positionFromFen } from "@/utils/chessops";
import type { Example } from "@/utils/accounts/weaknesses";
import { CLASSIFICATIONS, type Classification } from "@/utils/classification/types";
import styles from "./StatsPractice.module.css";

/** Whether `move` from `fen` is the engine's best move (compared as SAN, so castling notations agree). */
export function isBest(fen: string, move: NormalMove, best: string | null) {
  const [pos] = positionFromFen(fen);
  const target = best ? parseUci(best) : undefined;
  if (!pos || !target) return false;
  const played = normalizeMove(pos, move);
  if (!pos.isLegal(played)) return false;
  return makeSan(pos.clone(), played) === makeSan(pos.clone(), normalizeMove(pos, target));
}

/** Replays the player's own errors: find the move the engine preferred. */
export function StatsPractice({
  errors,
  onClose,
  onOpen,
}: {
  errors: Example[];
  onClose: () => void;
  onOpen: (e: Example) => void;
}) {
  const { t } = useTranslation();
  const showCoordinates = useAtomValue(showCoordinatesAtom);
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<"right" | "wrong" | "shown" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [solved, setSolved] = useState(0);
  const item = errors[index];
  const pos = useMemo(() => (item ? positionFromFen(item.fen)[0] : null), [item]);
  if (!item || !pos) return null;
  const color = pos.turn;
  const best = item.best ? parseUci(item.best) : undefined;
  const arrow =
    result && result !== "wrong" && best && "from" in best
      ? [{ orig: makeSquare(best.from) as Key, dest: makeSquare(best.to) as Key, brush: "green" }]
      : [];
  const next = () => {
    setIndex((i) => i + 1);
    setResult(null);
    setAttempt((a) => a + 1);
  };
  const done = index >= errors.length - 1 && result !== null && result !== "wrong";
  const kind = CLASSIFICATIONS.includes(item.kind as Classification)
    ? (item.kind as Classification)
    : null;
  return (
    <Modal
      opened
      onClose={onClose}
      size="auto"
      radius="lg"
      padding="lg"
      title={
        <Text fw={700}>{t("Weak.Practice.Title", { n: index + 1, total: errors.length })}</Text>
      }
    >
      <div className={styles.layout}>
        <div className={styles.board}>
          <Chessground
            key={item.fen + attempt}
            fen={item.fen}
            orientation={color}
            turnColor={color}
            coordinates={showCoordinates !== "no"}
            check={pos.isCheck() ? color : false}
            lastMove={undefined}
            drawable={{ enabled: true, visible: true, autoShapes: arrow }}
            movable={{
              free: false,
              color: result === null || result === "wrong" ? color : undefined,
              dests: chessgroundDests(pos),
              showDests: true,
              events: {
                after: (orig, dest) => {
                  const from = parseSquare(orig)!,
                    to = parseSquare(dest)!;
                  const piece = pos.board.get(from);
                  const rank = Math.floor(to / 8);
                  const promotion =
                    piece?.role === "pawn" && (rank === 0 || rank === 7) ? "queen" : undefined;
                  if (isBest(item.fen, { from, to, promotion }, item.best)) {
                    setResult("right");
                    setSolved((n) => n + 1);
                  } else {
                    setResult("wrong");
                    // Put the piece back for another try.
                    setAttempt((a) => a + 1);
                  }
                },
              },
            }}
          />
        </div>
        <div className={styles.side}>
          <div>
            <div className={styles.top}>
              <span>{index + 1 + " / " + errors.length}</span>
              <Badge variant="light" color="teal">
                {t("Weak.Practice.Solved", { n: solved })}
              </Badge>
            </div>
            <div className={styles.progress} style={{ marginTop: 8 }}>
              <div
                style={{
                  width:
                    ((index + (result && result !== "wrong" ? 1 : 0)) / errors.length) * 100 + "%",
                }}
              />
            </div>
          </div>
          <div className={styles.turn}>
            <span
              className={styles.dot}
              style={{ background: color === "white" ? "var(--cb-text)" : "var(--cb-bg)" }}
            />
            {t(color === "white" ? "Weak.Practice.White" : "Weak.Practice.Black")}
          </div>
          <div className={styles.card}>
            <span className={styles.played}>
              {kind && <ClassificationIcon classification={kind} size={22} title={false} />}
              <b>{item.san}</b>
            </span>
            <span>
              {t("Weak.Practice.Played", {
                move: item.san,
                opponent: item.game.opponent,
                date: item.game.date,
              })}
            </span>
          </div>
          {result === "right" && (
            <div className={styles.feedback} data-result="right">
              <IconCheck size={18} />
              {t("Weak.Practice.Right", { move: item.bestSan })}
            </div>
          )}
          {result === "wrong" && (
            <div className={styles.feedback} data-result="wrong">
              <IconX size={18} />
              {t("Weak.Practice.Wrong")}
            </div>
          )}
          {result === "shown" && (
            <div className={styles.feedback}>
              <IconBulb size={18} />
              {t("Weak.Practice.Answer", { move: item.bestSan })}
            </div>
          )}
          <div className={styles.actions}>
            {done ? (
              <Button radius="xl" onClick={onClose}>
                {t("Weak.Practice.Finish", { n: solved, total: errors.length })}
              </Button>
            ) : (
              <Button
                radius="xl"
                rightSection={<IconArrowRight size={16} />}
                onClick={next}
                disabled={index >= errors.length - 1}
              >
                {t("Weak.Practice.Next")}
              </Button>
            )}
            {(result === null || result === "wrong") && (
              <Button
                variant="default"
                radius="xl"
                leftSection={<IconBulb size={16} />}
                onClick={() => setResult("shown")}
              >
                {t("Weak.Practice.Show")}
              </Button>
            )}
            <Button
              variant="subtle"
              radius="xl"
              leftSection={<IconExternalLink size={16} />}
              onClick={() => onOpen(item)}
            >
              {t("Weak.OpenGame")}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
