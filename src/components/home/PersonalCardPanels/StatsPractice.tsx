import type { Key } from "@lichess-org/chessground/types";
import { Badge, Box, Button, Group, Modal, Stack, Text } from "@mantine/core";
import { IconBulb, IconCheck, IconExternalLink, IconX } from "@tabler/icons-react";
import { makeSquare, parseSquare, parseUci, type NormalMove } from "chessops";
import { normalizeMove } from "chessops/chess";
import { chessgroundDests } from "chessops/compat";
import { makeSan } from "chessops/san";
import { useAtomValue } from "jotai";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Chessground } from "@/chessground/Chessground";
import { showCoordinatesAtom } from "@/state/atoms";
import { positionFromFen } from "@/utils/chessops";
import type { Example } from "@/utils/accounts/weaknesses";

const SIZE = 384;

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
  return (
    <Modal
      opened
      onClose={onClose}
      size="auto"
      title={t("Weak.Practice.Title", { n: index + 1, total: errors.length })}
    >
      <Stack gap="sm" w={SIZE}>
        <Group justify="space-between" gap="xs">
          <Text size="sm" fw={600}>
            {t(color === "white" ? "Weak.Practice.White" : "Weak.Practice.Black")}
          </Text>
          <Badge variant="light">{t("Weak.Practice.Solved", { n: solved })}</Badge>
        </Group>
        <Box w={SIZE} h={SIZE}>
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
        </Box>
        <Text size="sm" c="dimmed">
          {t("Weak.Practice.Played", {
            move: item.san,
            opponent: item.game.opponent,
            date: item.game.date,
          })}
        </Text>
        {result === "right" && (
          <Group gap={6} c="teal">
            <IconCheck size={18} />
            <Text size="sm">{t("Weak.Practice.Right", { move: item.bestSan })}</Text>
          </Group>
        )}
        {result === "wrong" && (
          <Group gap={6} c="red">
            <IconX size={18} />
            <Text size="sm">{t("Weak.Practice.Wrong")}</Text>
          </Group>
        )}
        {result === "shown" && (
          <Text size="sm">{t("Weak.Practice.Answer", { move: item.bestSan })}</Text>
        )}
        <Group justify="space-between">
          <Button
            variant="subtle"
            size="xs"
            leftSection={<IconExternalLink size={14} />}
            onClick={() => onOpen(item)}
          >
            {t("Weak.OpenGame")}
          </Button>
          <Group gap="xs">
            {(result === null || result === "wrong") && (
              <Button
                variant="default"
                size="xs"
                leftSection={<IconBulb size={14} />}
                onClick={() => setResult("shown")}
              >
                {t("Weak.Practice.Show")}
              </Button>
            )}
            {done ? (
              <Button size="xs" onClick={onClose}>
                {t("Weak.Practice.Finish", { n: solved, total: errors.length })}
              </Button>
            ) : (
              <Button size="xs" onClick={next} disabled={index >= errors.length - 1}>
                {t("Weak.Practice.Next")}
              </Button>
            )}
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}
