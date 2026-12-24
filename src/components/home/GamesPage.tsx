import { Button, Group, ScrollArea, Stack, Title } from "@mantine/core";
import { IconDatabase } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { DatabaseViewer } from "./DatabaseViewer";

/** The player's games, ready to open for review. Databases are managed on their own page. */
export default function GamesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <ScrollArea h="100%" offsetScrollbars>
      <Stack p="lg" gap="md">
        <Group justify="space-between">
          <Title order={1}>{t("SideBar.Games")}</Title>
          <Button
            variant="default"
            leftSection={<IconDatabase size="1rem" />}
            onClick={() => void navigate({ to: "/databases" })}
          >
            {t("Games.ManageDatabases")}
          </Button>
        </Group>
        <DatabaseViewer />
      </Stack>
    </ScrollArea>
  );
}
