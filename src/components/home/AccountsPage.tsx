import { Drawer, Stack } from "@mantine/core";
import { useAtomValue } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { sessionsAtom } from "@/state/atoms";
import css from "./AccountStats.module.css";
import Accounts from "./Accounts";
import Databases from "./Databases";

/** Stats. Accounts and the background analysis open in a drawer. */
function AccountsPage() {
  const { t } = useTranslation();
  const sessions = useAtomValue(sessionsAtom);
  const [managing, setManaging] = useState(false);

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
