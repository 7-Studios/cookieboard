import { Button, Loader } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconBarbell, IconRefresh, IconUserPlus } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { MiniBoard } from "@/components/databases/gameCard/GameParts";
import { sessionsAtom } from "@/state/atoms";
import { reportAccuracies } from "@/utils/accounts/accuracy";
import { analysisProgressAtom } from "@/utils/accounts/analysisSettings";
import { useOpenAccountGame } from "@/utils/accounts/openGame";
import { PRACTICE_SIZE, practiceProgress, reviewsAtom } from "@/utils/accounts/practice";
import { accountGames } from "@/utils/accounts/stats";
import { useAccountGames } from "@/utils/accounts/useAccountGames";
import { type Example, weaknesses } from "@/utils/accounts/weaknesses";
import { THEMES, type Theme } from "@/utils/reports/themes";
import { AnalysisCoverage } from "./AnalysisCoverage";
import css from "./MistakesPage.module.css";
import { THEME_ICONS } from "./PersonalCardPanels/findings";
import { PracticeButton } from "./PersonalCardPanels/PracticeButton";
import { PracticeTrack } from "./PersonalCardPanels/PracticeTrack";
import { useReviewText } from "./PersonalCardPanels/practiceText";
import { PracticeRun } from "./PersonalCardPanels/StatsPractice";

/** Every mistake of the player's analysed games, from all accounts, to train on. */
export default function MistakesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const open = useOpenAccountGame();
  const sessions = useAtomValue(sessionsAtom);
  const { data, isLoading, error } = useAccountGames();
  const games = useMemo(() => accountGames(data ?? []), [data]);
  // Reload as the background queue finishes each report, keeping the page meanwhile.
  const { coverage } = useAtomValue(analysisProgressAtom);
  const analysed = Object.values(coverage).reduce((n, c) => n + c.done, 0);
  const { data: scores, error: scoresError } = useSWR(
    data ? ["accountAccuracy", games.map((g) => g.report_hash), analysed] : null,
    () => reportAccuracies(games),
    { revalidateOnFocus: false, keepPreviousData: true },
  );
  const errors = useMemo(() => (scores ? weaknesses(games, scores).errors : null), [games, scores]);
  /** What is being trained: every mistake or one type. */
  const [training, setTraining] = useState<Theme | "all" | null>(null);
  const ofTheme = (theme: Theme | "all") =>
    (errors ?? []).filter((e) => theme === "all" || e.theme === theme);

  if (training)
    return (
      <div className={css.training}>
        <PracticeRun
          page
          pool={ofTheme(training)}
          onClose={() => setTraining(null)}
          onOpen={(e) =>
            void open(e.game, e.ply).then((found) => {
              if (!found) notifications.show({ color: "red", message: t("Weak.NotFound") });
            })
          }
        />
      </div>
    );

  const problem = error || scoresError;
  let body: ReactNode;
  if (!sessions.length)
    body = (
      <div className={css.empty}>
        <p>{t("Weak.Page.NoAccounts")}</p>
        <Button
          leftSection={<IconUserPlus size={18} />}
          onClick={() => void navigate({ to: "/accounts", search: { view: "add" } })}
        >
          {t("Weak.Page.AddAccount")}
        </Button>
      </div>
    );
  else if (problem) body = <p>{t("Home.Databases.ErrorLoading", { error: String(problem) })}</p>;
  else if (isLoading || !errors) body = <Loader />;
  else if (!errors.some((e) => e.best)) body = <p className={css.empty}>{t("Weak.Page.Empty")}</p>;
  else
    body = (
      <>
        <Overview pool={errors} onStart={() => setTraining("all")} />
        <h2>{t("Weak.Page.ByType")}</h2>
        <div className={css.types}>
          {THEMES.map((theme) => ({ theme, pool: ofTheme(theme).filter((e) => e.best) }))
            .filter(({ pool }) => pool.length > 0)
            .sort((a, b) => b.pool.length - a.pool.length)
            .map(({ theme, pool }) => {
              const Glyph = THEME_ICONS[theme];
              return (
                <article key={theme} className={css.type}>
                  <h3>
                    <Glyph size={19} />
                    {t("Weak.Theme." + theme)}
                  </h3>
                  <PracticeButton pool={pool} onStart={() => setTraining(theme)} />
                </article>
              );
            })}
        </div>
      </>
    );
  return (
    <div className={css.page}>
      <header className={css.header}>
        <h1>{t("Weak.Page.Title")}</h1>
        {sessions.length > 0 && <AnalysisCoverage />}
      </header>
      {body}
    </div>
  );
}

/** What is left to do today, with the next position to train. */
function Overview({ pool, onStart }: { pool: Example[]; onStart: () => void }) {
  const { t } = useTranslation();
  const reviewText = useReviewText();
  const progress = practiceProgress(pool, useAtomValue(reviewsAtom));
  const { pending, due, done, learned, reviewing, nextReview, total } = progress;
  const n = Math.min(pending.length, PRACTICE_SIZE);
  const next = pending[0] ?? done[0];
  const numbers: [number, string][] = [
    [due, t("Weak.Page.Review")],
    [pending.length - due, t("Weak.Page.New")],
    [reviewing - due, t("Weak.Page.Reviewing")],
    [learned, t("Weak.Page.Learned")],
  ];
  return (
    <section className={css.overview}>
      <div className={css.today}>
        <p>{t("Weak.Page.Desc")}</p>
        <dl>
          {numbers.map(([value, label]) => (
            <div key={label}>
              <dd>{value}</dd>
              <dt>{label}</dt>
            </div>
          ))}
        </dl>
        <PracticeTrack progress={progress} />
        <span className={css.totals}>
          {t("Weak.Practice.LearnedOf", { n: learned, total })}
          {n === 0 && nextReview !== null && <span>{reviewText.next(nextReview)}</span>}
        </span>
        <Button
          size="md"
          variant={n === 0 ? "default" : "filled"}
          leftSection={n === 0 ? <IconRefresh size={18} /> : <IconBarbell size={18} />}
          onClick={onStart}
        >
          {n === 0
            ? t("Weak.Practice.ReviewDone")
            : n === 1
              ? t("Stats.TrainPosition")
              : t("Stats.TrainPositions", { n })}
        </Button>
      </div>
      <button
        type="button"
        className={css.board}
        aria-label={t("Weak.Practice.Heading")}
        onClick={onStart}
      >
        <MiniBoard fen={next.fen} size={288} flip={next.fen.split(" ")[1] === "b"} />
      </button>
    </section>
  );
}
