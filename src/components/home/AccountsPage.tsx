import css from "./AccountStats.module.css";
import { Stack } from "@mantine/core";
import { useAtomValue } from "jotai";
import { sessionsAtom } from "@/state/atoms";
import Accounts from "./Accounts";
import Databases from "./Databases";

function AccountsPage() {
  const sessions = useAtomValue(sessionsAtom);

  return (
    <div className={css.page} style={!sessions.length ? { gridTemplateColumns: "1fr" } : undefined}>
      <Stack h="100%" mih={0}>
        <Accounts />
      </Stack>

      {sessions.length > 0 && <Databases />}
    </div>
  );
}

export default AccountsPage;
