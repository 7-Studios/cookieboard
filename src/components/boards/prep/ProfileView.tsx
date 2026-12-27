import { Loader, Text, Tooltip } from "@mantine/core";
import { IconInfoCircle } from "@tabler/icons-react";
import { type ReactNode, useEffect } from "react";
import { useTranslation } from "react-i18next";
import useSWRImmutable from "swr/immutable";
import { commands, type PlayerProfile, type Share } from "@/bindings";
import type { ProfileSetup } from "@/utils/accounts/usePlayerProfile";
import type { LocalEngine } from "@/utils/engines";
import { checked } from "@/utils/reports/archive";
import css from "./prep.module.css";

/** Fewer cases than this say nothing about a habit or a prediction. */
const MIN_CASES = 20;
const percent = (share: number) => Math.round(100 * share) + "%";

function Heading({ children, hint }: { children: ReactNode; hint: string }) {
  return (
    <h3 className={css.heading}>
      {children}
      <Tooltip label={hint} multiline maw={320} events={{ hover: true, focus: true, touch: true }}>
        <IconInfoCircle
          size={16}
          color="var(--cb-text-secondary)"
          tabIndex={0}
          role="img"
          aria-label={hint}
        />
      </Tooltip>
    </h3>
  );
}

/** How well the profile guessed games it had not seen, next to simpler ways of guessing. */
function Prediction({ setup, engine }: { setup: ProfileSetup; engine: LocalEngine | null }) {
  const { t } = useTranslation();
  const { samples, memory } = setup;
  const id = "profile-test|" + memory;
  const { data, error } = useSWRImmutable(
    samples && engine && samples.length >= 10 ? [id, engine.path] : null,
    async () => {
      const result = checked(await commands.testPlayerProfile(id, samples!, engine!.path));
      // Cancelled by leaving the screen: the next visit starts again.
      if (!result) throw new Error("cancelled");
      return result;
    },
    { shouldRetryOnError: false, revalidateOnMount: true },
  );
  useEffect(() => () => void commands.cancelAnalysis(id).catch(() => {}), [id]);

  const phases = [
    t("Board.Analysis.Opening"),
    t("Board.Analysis.Middlegame"),
    t("Board.Analysis.Endgame"),
  ];
  if (!samples || samples.length < 10) return <Text c="dimmed">{t("Prep.Match.MoreGames")}</Text>;
  if (error && !data) return <Text c="dimmed">{t("Prep.Match.Failed")}</Text>;
  if (!data)
    return (
      <div className={css.lineBar} role="status">
        <span className={css.quiet}>{t("Prep.Match.Testing")}</span>
        <Loader size="xs" />
      </div>
    );
  const tested = data.phases.reduce((sum, p) => sum + p.positions, 0);
  const average = (key: "profileChance" | "ratingChance") =>
    percent(data.phases.reduce((sum, p) => sum + (p[key] ?? 0), 0) / Math.max(1, tested));
  return (
    <>
      <table className={css.table}>
        <thead>
          <tr>
            <th>{t("Profile.Phase")}</th>
            <th className={css.right}>{t("Prep.Match.Profile")}</th>
            <th className={css.right}>{t("Prep.Match.Repertoire")}</th>
            <th className={css.right}>{t("Prep.Match.Engine")}</th>
          </tr>
        </thead>
        <tbody>
          {data.phases.map((p, i) => (
            <tr key={phases[i]}>
              <td>{phases[i]}</td>
              {p.positions < MIN_CASES ? (
                <td className={`${css.right} ${css.quiet}`} colSpan={3}>
                  {t("Prep.Match.Insufficient")}
                </td>
              ) : (
                <>
                  <td className={css.right}>
                    <b>{percent(p.profile / p.positions)}</b>
                  </td>
                  <td className={css.right}>
                    {p.repertoire ? percent(p.repertoire / p.positions) : "–"}
                  </td>
                  <td className={css.right}>{percent(p.engine / p.positions)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {tested >= MIN_CASES && (
        <Text size="sm" c="dimmed">
          {t("Prep.Match.Chance", {
            profile: average("profileChance"),
            rating: average("ratingChance"),
          })}
        </Text>
      )}
      {tested >= 3 * MIN_CASES && (
        <>
          <Heading hint={t("Prep.Similar.Hint")}>{t("Prep.Similar.Title")}</Heading>
          <dl className={css.facts}>
            {(
              [
                [t("Profile.Captures"), data.captures],
                [t("Profile.Checks"), data.checks],
                [t("Prep.Style.Pawns"), data.pawnMoves],
              ] as const
            ).map(([label, habit]) => (
              <div key={label} style={{ display: "contents" }}>
                <dt>{label}</dt>
                <dd>
                  {t("Prep.Similar.Pair", {
                    player: percent(habit.player ?? 0),
                    profile: percent(habit.profile ?? 0),
                  })}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </>
  );
}

function Style({ profile }: { profile: PlayerProfile }) {
  const { t, i18n } = useTranslation();
  const { style, phases } = profile;
  const share = ({ n, total }: Share) =>
    total < MIN_CASES ? t("Prep.Match.Insufficient") : percent(n / total);
  const errors = phases.reduce((sum, p) => sum + p.mistakes, 0);
  const evaluated = phases.reduce((sum, p) => sum + p.evaluated, 0);
  const seconds = phases.map((p) =>
    p.medianSeconds === null
      ? "–"
      : p.medianSeconds.toLocaleString(i18n.language, { maximumFractionDigits: 1 }),
  );
  const rows: [string, string][] = [
    [t("Prep.Style.Castled"), share(style.castled)],
    [t("Prep.Style.QueensOff"), share(style.queensOff)],
    [t("Prep.Style.Captures"), share(style.captures)],
    [t("Prep.Style.Checks"), share(style.checks)],
    [t("Prep.Style.Converted"), share(style.converted)],
    [t("Prep.Style.Saved"), share(style.saved)],
    [
      t("Prep.Style.Pace"),
      seconds.every((s) => s === "–") ? t("Prep.Match.Insufficient") : seconds.join(" / ") + " s",
    ],
    [
      t("Prep.Style.Errors"),
      evaluated >= 100 ? percent(errors / evaluated) : t("Prep.Style.Estimated"),
    ],
  ];
  if (evaluated >= 100) {
    rows.push(
      [
        t("Prep.Style.Pressure"),
        share({ n: profile.pressureErrors, total: profile.pressureMoves }),
      ],
      [
        t("Prep.Style.AfterError"),
        share({ n: profile.afterErrorErrors, total: profile.afterErrorMoves }),
      ],
    );
  }
  return (
    <dl className={css.facts}>
      {rows.map(([label, value]) => (
        <div key={label} style={{ display: "contents" }}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ProfileView({
  setup,
  profile,
  engine,
}: {
  setup: ProfileSetup;
  profile: PlayerProfile;
  engine: LocalEngine | null;
}) {
  const { t } = useTranslation();
  const ratings = [
    profile.rapidRating > 0 && `${profile.rapidRating} (${t("Databases.Speed.rapid")})`,
    profile.blitzRating > 0 && `${profile.blitzRating} (${t("Databases.Speed.blitz")})`,
  ].filter(Boolean);
  return (
    <>
      <section className={css.section}>
        <Heading hint={t("Prep.Match.Hint")}>{t("Prep.Match.Title")}</Heading>
        <Prediction setup={setup} engine={engine} />
      </section>
      <section className={css.section}>
        <Heading hint={t("Prep.Style.Hint")}>{t("Prep.Style.Title")}</Heading>
        <Style profile={profile} />
      </section>
      <section className={css.section}>
        <Heading hint={t("Prep.Sample.Hint")}>{t("Prep.Sample.Title")}</Heading>
        <dl className={css.facts}>
          <dt>{t("Prep.Sample.Colors")}</dt>
          <dd>
            {t("Prep.Sample.Sides", { white: profile.whiteGames, black: profile.blackGames })}
          </dd>
          <dt>{t("Home.Personal.Rating")}</dt>
          <dd>{ratings.join(" · ") || "–"}</dd>
          <dt>{t("Prep.Sample.Positions")}</dt>
          <dd>{Object.keys(profile.book).length}</dd>
          <dt>{t("Prep.Sample.Coverage")}</dt>
          <dd>
            {profile.tested < MIN_CASES
              ? t("Prep.Match.Insufficient")
              : percent(profile.known / profile.tested)}
          </dd>
        </dl>
      </section>
    </>
  );
}
