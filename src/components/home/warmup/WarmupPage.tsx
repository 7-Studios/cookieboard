import { Button, Progress } from "@mantine/core";
import { IconUserPlus } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useAtom, useAtomValue } from "jotai";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { AnalysisCoverage } from "@/components/home/AnalysisCoverage";
import { sessionsAtom } from "@/state/atoms";
import {
  comparableWarmups,
  HISTORY_SIZE,
  warmupHistoryAtom,
  type WarmupPlan,
  type WarmupResult,
} from "@/utils/accounts/warmup";
import { useWarmupData, type WarmupData } from "./useWarmupData";
import css from "./Warmup.module.css";
import { WarmupSession } from "./WarmupSession";
import { WarmupSetup } from "./WarmupSetup";
import { WarmupSummary } from "./WarmupSummary";

export default function WarmupPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const sessions = useAtomValue(sessionsAtom);
  const [history, setHistory] = useAtom(warmupHistoryAtom);
  const { data, progress, isLoading, error } = useWarmupData();
  const [run, setRun] = useState<{ data: WarmupData; plan: WarmupPlan } | null>(null);
  const [done, setDone] = useState<{
    result: WarmupResult;
    missed: number;
    before: WarmupResult[];
  } | null>(null);

  const reset = () => {
    setRun(null);
    setDone(null);
  };
  if (run) {
    if (done)
      return (
        <WarmupSummary
          result={done.result}
          missed={done.missed}
          history={done.before}
          weakest={run.data.weakest}
          onReset={reset}
        />
      );
    return (
      <WarmupSession
        data={run.data}
        plan={run.plan}
        onClose={reset}
        onDone={(result, missed) => {
          if (!Object.values(result.scores).some((score) => score.total)) return reset();
          setDone({ result, missed, before: comparableWarmups(result, history) });
          setHistory((all) => [...all, result].slice(-HISTORY_SIZE));
        }}
      />
    );
  }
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
  if (!data.pool.length && !data.openings.length)
    return message(t("Warmup.Empty"), <AnalysisCoverage />);
  return <WarmupSetup data={data} history={history} onStart={(plan) => setRun({ data, plan })} />;
}
