import { Button } from "@mantine/core";
import { IconExternalLink, IconPlayerPlay } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useAtomValue, useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { activeTabAtom, sessionsAtom, tabsAtom } from "@/state/atoms";
import {
  LEVELS,
  offDay,
  STAGES,
  USUAL_AFTER,
  usualShare,
  type WarmupResult,
} from "@/utils/accounts/warmup";
import { createTab } from "@/utils/tabs";
import type { WarmupData } from "./useWarmupData";
import css from "./Warmup.module.css";

const CHESS_COM = "https://www.chess.com/play/online";
const LICHESS = "https://lichess.org";

/** How the warm-up went beside the player's usual, and where to play now. */
export function WarmupSummary({
  result,
  missed,
  history,
  weakest,
  onReset,
}: {
  result: WarmupResult;
  missed: number;
  /** The warm-ups before this one. */
  history: WarmupResult[];
  onReset: () => void;
  weakest: WarmupData["weakest"];
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const sessions = useAtomValue(sessionsAtom);
  const setTabs = useSetAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);
  const off = offDay(result, history);
  const compared = history.length >= USUAL_AFTER;
  const enoughAnswers = LEVELS.reduce((n, level) => n + result.scores[level].total, 0) >= 10;
  // This warm-up is already one of those the next ones are compared with.
  const missing = USUAL_AFTER - history.length - 1;
  const site = sessions.some((s) => s.chessCom)
    ? { name: "Chess.com", url: CHESS_COM }
    : { name: "Lichess", url: LICHESS };

  const playHere = () => {
    void createTab({ tab: { type: "play", name: t("Home.NewGame") }, setTabs, setActiveTab });
    void navigate({ to: "/" });
  };

  return (
    <div className={css.center}>
      <section className={css.card}>
        <div className={css.intro}>
          <h1>{t(off ? "Warmup.Done.OffTitle" : "Warmup.Done.Title")}</h1>
          <p>
            {off ? t("Warmup.Done.Off") : compared && enoughAnswers ? t("Warmup.Done.Usual") : null}{" "}
            {weakest && t("Warmup.Done.Weakest", weakest)}
          </p>
        </div>
        <dl className={css.scores}>
          {STAGES.filter((stage) => result.scores[stage].total > 0).map((stage) => {
            const { right, total } = result.scores[stage];
            const usual = usualShare(history, stage);
            return (
              <div key={stage}>
                <dt>
                  <b>{t("Warmup.Stage." + stage)}</b>
                  <span>{t("Warmup.About." + stage)}</span>
                </dt>
                <dd>
                  <b>{t("Weak.Practice.Of", { n: right, total })}</b>
                  {usual !== null && (
                    <span>{t("Warmup.Done.Average", { n: Math.round(usual * total) })}</span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
        <div className={css.play}>
          <Button
            size="md"
            radius="xl"
            leftSection={<IconExternalLink size={18} />}
            onClick={() => void openUrl(site.url)}
          >
            {t("Warmup.Done.PlayOn", { site: site.name })}
          </Button>
          <Button
            variant="default"
            size="md"
            radius="xl"
            leftSection={<IconPlayerPlay size={18} />}
            onClick={playHere}
          >
            {t("Warmup.Done.PlayHere")}
          </Button>
        </div>
        <div className={css.notes}>
          {missed > 0 && (
            <span>
              {missed === 1
                ? t("Warmup.Done.OneToPuzzles")
                : t("Warmup.Done.ToPuzzles", { n: missed })}
            </span>
          )}
          {!compared && (
            <span>
              {missing === 0
                ? t("Warmup.Done.LastUncompared")
                : missing === 1
                  ? t("Warmup.Done.OneUncompared")
                  : t("Warmup.Done.Uncompared", { n: missing })}
            </span>
          )}
        </div>
        <div className={css.play}>
          <Button variant="subtle" radius="xl" onClick={onReset}>
            {t("Warmup.Home.Again")}
          </Button>
          {missed > 0 && (
            <Button variant="light" radius="xl" onClick={() => void navigate({ to: "/practice" })}>
              {t("Warmup.Review")}
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
