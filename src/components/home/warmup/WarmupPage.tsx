import { Button, Progress } from "@mantine/core";
import { IconPlayerPlay, IconUserPlus } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useAtom, useAtomValue } from "jotai";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { AnalysisCoverage } from "@/components/home/AnalysisCoverage";
import { useOpenHome } from "@/components/tabs/useOpenHome";
import { sessionsAtom } from "@/state/atoms";
import {
  ENOUGH_GAMES,
  HISTORY_SIZE,
  warmupHistoryAtom,
  type WarmupResult,
} from "@/utils/accounts/warmup";
import { useWarmupData } from "./useWarmupData";
import css from "./Warmup.module.css";
import { WarmupSession } from "./WarmupSession";
import { WarmupSummary } from "./WarmupSummary";

/** Ten minutes before playing: three levels from the player's own games, then their openings. */
export default function WarmupPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const openHome = useOpenHome();
  const sessions = useAtomValue(sessionsAtom);
  const [history, setHistory] = useAtom(warmupHistoryAtom);
  const { data, progress, isLoading, error } = useWarmupData();
  /** The player knows the levels will be short, with few analysed games. */
  const [short, setShort] = useState(false);
  const [done, setDone] = useState<{
    result: WarmupResult;
    missed: number;
    before: WarmupResult[];
  } | null>(null);

  if (done && data)
    return (
      <WarmupSummary
        result={done.result}
        missed={done.missed}
        history={done.before}
        weakest={data.weakest}
      />
    );
  const message = (text: string, action?: ReactNode) => (
    <div className={css.center}>
      <section className={css.card}>
        <div className={css.intro}>
          <h1>{t("Warmup.Title")}</h1>
          <p>{text}</p>
        </div>
        {action}
      </section>
    </div>
  );
  if (!sessions.length)
    return message(
      t("Warmup.NoAccounts"),
      <Button
        size="md"
        radius="xl"
        leftSection={<IconUserPlus size={18} />}
        onClick={() => void navigate({ to: "/accounts", search: { view: "add" } })}
      >
        {t("Weak.Page.AddAccount")}
      </Button>,
    );
  if (error) return message(t("Home.Databases.ErrorLoading", { error: String(error) }));
  if (isLoading || !data)
    return message(
      t("Warmup.Loading"),
      <Progress value={progress * 100} aria-label={t("Warmup.Loading")} />,
    );
  if (!data.pool.length) return message(t("Warmup.Empty"), <AnalysisCoverage />);
  if (data.games < ENOUGH_GAMES && !short)
    return message(
      t("Warmup.Few", { n: data.games, enough: ENOUGH_GAMES }),
      <>
        <AnalysisCoverage />
        <Button
          size="md"
          radius="xl"
          leftSection={<IconPlayerPlay size={18} />}
          onClick={() => setShort(true)}
        >
          {t("Warmup.StartAnyway")}
        </Button>
      </>,
    );
  return (
    <WarmupSession
      data={data}
      onClose={openHome}
      onDone={(result, missed) => {
        setDone({ result, missed, before: history });
        setHistory([...history, result].slice(-HISTORY_SIZE));
      }}
    />
  );
}
