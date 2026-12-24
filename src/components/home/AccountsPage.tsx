import { Drawer, Stack, Title } from "@mantine/core";
import { useSearch } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { sessionsAtom } from "@/state/atoms";
import css from "./AccountStats.module.css";
import Accounts from "./Accounts";
import { isManagingAccounts } from "./accountsView";
import Databases from "./Databases";

/**
 * Stats, with the accounts and the background analysis in a drawer. `?view=manage`
 * (Accounts in the sidebar) shows only the accounts, `?view=add` also opens the form.
 */
function AccountsPage() {
  const { t } = useTranslation();
  const { view } = useSearch({ from: "/accounts" });
  const sessions = useAtomValue(sessionsAtom);
  const [managing, setManaging] = useState(false);

  if (isManagingAccounts(view)) {
    return (
      <div className={css.managePage}>
        <Title order={1} fz="1.9rem">
          {t("Stats.Accounts")}
        </Title>
        <Stack maw={560}>
          <Accounts key={view} adding={view === "add"} />
        </Stack>
      </div>
    );
  }

  if (!sessions.length) {
    return (
      <div className={css.page}>
        <Accounts />
      </div>
    );
  }

  return (
    <div className={css.page}>
      <Databases onAccounts={() => setManaging(true)} />
      {/* Kept mounted: it also receives the Lichess login. */}
      <Drawer
        keepMounted
        opened={managing}
        onClose={() => setManaging(false)}
        position="right"
        size="md"
        title={t("Stats.Accounts")}
      >
        <Stack>
          <Accounts />
        </Stack>
      </Drawer>
    </div>
  );
}

export default AccountsPage;
