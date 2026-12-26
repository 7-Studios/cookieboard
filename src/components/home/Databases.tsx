import {
  Button,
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
import { notifications } from "@mantine/notifications";
import {
  getSessionUsername,
  sessionOwner,
  useAccountGames,
} from "@/utils/accounts/useAccountGames";
import { useAccountSync } from "@/utils/accounts/useAccountSync";
import { events } from "@/bindings";
import { sessionsAtom } from "@/state/atoms";
import AccountStats from "./AccountStats";

function Databases({ onAccounts }: { onAccounts: () => void }) {
  const { t } = useTranslation();
  const sessions = useAtomValue(sessionsAtom);
  const players = Array.from(new Set(sessions.map(sessionOwner)));
  const [selection, setName] = useState("");
  const name = players.includes(selection) ? selection : players[0];
  const { databases, data: personalInfo, isLoading, error, mutate } = useAccountGames(name);
  const syncAccount = useAccountSync();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      for (const session of sessions.filter((s) => sessionOwner(s) === name)) {
        const title = getSessionUsername(session);
        const type = session.chessCom ? "chesscom" : "lichess";
        const filename = `${title}_${type}.duckdb`.toLowerCase();
        await syncAccount({
          type,
          title,
          database: databases?.find((d) => d.filename.toLowerCase() === filename) ?? null,
          total: session.lichess?.account.count?.all,
          token: session.lichess?.accessToken,
        });
      }
      await mutate();
    } catch (cause) {
      notifications.show({
        title: t("Common.Error"),
        message: cause instanceof Error ? cause.message : String(cause),
        color: "red",
      });
    } finally {
      setRefreshing(false);
    }
  };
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
      {isLoading && (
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
              <ThemeIcon size={80} radius="100%" variant="light" color="caramel">
                <Loader color="caramel" type="bars" />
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
      {error && (
        <Text ta="center">{t("Home.Databases.ErrorLoading", { error: String(error) })}</Text>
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
                <ThemeIcon size={80} radius="100%" variant="light" color="caramel">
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
                <Button variant="default" onClick={onAccounts}>
                  {t("Stats.Accounts")}
                </Button>
              </Stack>
            </Center>
          </Paper>
        ) : (
          <AccountStats
            key={name}
            name={name}
            players={players}
            setName={setName}
            onRefresh={() => void refresh()}
            refreshing={refreshing}
            onAccounts={onAccounts}
            sources={personalInfo}
          />
        ))}
    </>
  );
}

export default Databases;
