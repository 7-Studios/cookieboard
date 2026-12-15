import {
  Alert,
  Button,
  Group,
  Modal,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type ChessComDailyGame,
  getChessComDailyGames,
  getLichessPlayingId,
  parseLichessGameId,
} from "@/utils/live";
import type { LiveSource } from "@/utils/tabs";

type Site = "lichess" | "chesscom";

export default function LiveGameModal({
  opened,
  onClose,
  onWatch,
}: {
  opened: boolean;
  onClose: () => void;
  onWatch: (live: LiveSource, name: string) => void;
}) {
  const { t } = useTranslation();
  const [site, setSite] = useState<Site>("lichess");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dailyGames, setDailyGames] = useState<ChessComDailyGame[] | null>(null);

  const reset = (next: Site) => {
    setSite(next);
    setError(null);
    setDailyGames(null);
  };

  const search = async () => {
    const text = input.trim();
    if (!text) return;
    setLoading(true);
    setError(null);
    setDailyGames(null);
    try {
      if (site === "lichess") {
        const gameId = parseLichessGameId(text) ?? (await getLichessPlayingId(text));
        if (!gameId) {
          setError(t("Live.Modal.NotPlaying", { user: text }));
          return;
        }
        onWatch({ kind: "lichess", gameId }, t("Live.TabName"));
      } else {
        const games = await getChessComDailyGames(text);
        if (games.length === 0) setError(t("Live.Modal.NoDailyGames", { user: text }));
        else setDailyGames(games);
      }
    } catch (e) {
      setError(
        e instanceof Error && e.message === "not-found"
          ? t("Live.Modal.UserNotFound", { user: text })
          : t("Live.Modal.Failed"),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title={t("Live.Modal.Title")} size="lg">
      <Stack>
        <SegmentedControl
          value={site}
          onChange={(v) => reset(v as Site)}
          data={[
            { value: "lichess", label: t("Live.Modal.LichessLive") },
            { value: "chesscom", label: t("Live.Modal.ChessComDaily") },
          ]}
        />
        <Text size="sm" c="dimmed">
          {site === "lichess" ? t("Live.Modal.LichessHelp") : t("Live.Modal.ChessComHelp")}
        </Text>
        <Group align="flex-end" wrap="nowrap">
          <TextInput
            flex={1}
            label={
              site === "lichess" ? t("Live.Modal.LichessInput") : t("Live.Modal.ChessComInput")
            }
            value={input}
            onChange={(e) => setInput(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") search();
            }}
            data-autofocus
          />
          <Button radius="xl" loading={loading} onClick={search} disabled={!input.trim()}>
            {site === "lichess" ? t("Live.Modal.Watch") : t("Live.Modal.Search")}
          </Button>
        </Group>

        {error && (
          <Alert color="orange" variant="light">
            {error}
          </Alert>
        )}

        {dailyGames && (
          <Stack gap="xs">
            {dailyGames.map((game) => (
              <Paper key={game.url} withBorder p="sm">
                <Group justify="space-between" wrap="nowrap">
                  <Stack gap={0} style={{ minWidth: 0 }}>
                    <Text fw={600} truncate>
                      {game.white} – {game.black}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {game.turn === "white"
                        ? t("Live.Modal.WhiteToMove")
                        : t("Live.Modal.BlackToMove")}
                    </Text>
                  </Stack>
                  <Button
                    radius="xl"
                    variant="light"
                    onClick={() =>
                      onWatch(
                        { kind: "chesscom", url: game.url, player: input.trim() },
                        `${game.white} – ${game.black}`,
                      )
                    }
                  >
                    {t("Live.Modal.Watch")}
                  </Button>
                </Group>
              </Paper>
            ))}
          </Stack>
        )}

        <Text size="xs" c="dimmed">
          {t("Live.Modal.FairPlay")}
        </Text>
      </Stack>
    </Modal>
  );
}
