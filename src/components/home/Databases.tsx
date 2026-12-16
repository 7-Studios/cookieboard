import {
  Center,
  Loader,
  Paper,
  Progress,
  Select,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { IconDatabaseOff } from "@tabler/icons-react";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import type { PlayerGameInfo } from "@/bindings";
import { commands, events } from "@/bindings";
import { sessionsAtom } from "@/state/atoms";

import { getDatabases } from "@/utils/db";
import type { Session } from "@/utils/session";
import { unwrap } from "@/utils/unwrap";
import AccountStats from "./AccountStats";

function getSessionUsername(session: Session): string {
  const username = session.lichess?.account.username || session.chessCom?.username;
  if (username === undefined) {
    throw new Error("Session does not have a username");
  }
  return username;
}

function Databases() {
  const { t } = useTranslation();
  const sessions = useAtomValue(sessionsAtom);
  const owner = (session: Session) => session.player || getSessionUsername(session);
  const players = Array.from(new Set(sessions.map(owner)));
  const [selection, setName] = useState("");
  const name = players.includes(selection) ? selection : players[0];
  const { data: databases, error: dbError } = useSWR("databases", getDatabases);
  const sources = sessions
    .filter((s) => owner(s) === name)
    .flatMap((session) => {
      const player = getSessionUsername(session);
      const site = session.chessCom ? "Chess.com" : "Lichess";
      const filename = player + (session.chessCom ? "_chesscom.duckdb" : "_lichess.duckdb");
      const db = databases?.find((d) => d.filename.toLowerCase() === filename.toLowerCase());
      return db?.type === "success" ? [{ file: db.file, player, site, count: db.game_count }] : [];
    });
  const {
    data: personalInfo,
    isLoading,
    error,
  } = useSWR(
    databases && name ? ["accountStats", name, sources] : null,
    () =>
      Promise.all(
        sources.map(async (source) => {
          const info: PlayerGameInfo = unwrap(
            await commands.getPlayersGameInfo(source.file, source.player, true),
          );
          return { ...source, games: info.site_stats_data.flatMap((group) => group.data) };
        }),
      ),
    { revalidateOnFocus: false },
  );

  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const unlisten = events.databaseProgress.listen((e) => {
      setProgress(e.payload.progress);
    });

    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  return (
    <>
      {(isLoading || (!databases && !dbError)) && (
        <Paper
          h="100%"
          shadow="sm"
          p="md"
          withBorder
          style={{
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <Center h="100%">
            <Stack w="100%" maw={400} align="center" gap="md">
              <ThemeIcon size={80} radius="100%" variant="light" color="blue">
                <Loader color="blue" type="bars" />
              </ThemeIcon>
              <Title order={3}>{t("Home.Databases.ProcessingGames")}</Title>
              <Progress w="100%" value={progress} animated striped size="md" radius="xl" />
              <Text fw="bold" fz="sm" c="dimmed">
                {Math.round(progress)}%
              </Text>
            </Stack>
          </Center>
        </Paper>
      )}
      {(error || dbError) && (
        <Text ta="center">
          {t("Home.Databases.ErrorLoading", { error: String(error || dbError) })}
        </Text>
      )}
      {personalInfo &&
        (personalInfo.length === 0 ? (
          <Paper
            h="100%"
            shadow="sm"
            p="md"
            withBorder
            style={{
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <Center h="100%">
              <Stack align="center" gap="md">
                <ThemeIcon size={80} radius="100%" variant="light" color="blue">
                  <IconDatabaseOff size={40} />
                </ThemeIcon>
                <Title order={3}>{t("Home.Databases.Empty.Title")}</Title>
                <Text c="dimmed" ta="center" maw={400}>
                  {t("Home.Databases.Empty.Description")}
                </Text>

                <Select
                  value={name}
                  data={players}
                  onChange={(e) => setName(e || "")}
                  clearable={false}
                  allowDeselect={false}
                  fw="bold"
                  styles={{
                    input: {
                      textAlign: "center",
                      fontSize: "1.25rem",
                    },
                  }}
                  mt="md"
                />
              </Stack>
            </Center>
          </Paper>
        ) : (
          <AccountStats
            key={name}
            name={name}
            players={players}
            setName={setName}
            sources={personalInfo}
          />
        ))}
    </>
  );
}

export default Databases;
