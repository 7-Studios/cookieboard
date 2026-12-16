import { Group, Paper, Progress, Tooltip } from "@mantine/core";
import { IconInfoCircle, IconTargetArrow } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { averageAccuracy, reportAccuracies } from "@/utils/accounts/accuracy";
import type { Game } from "@/utils/accounts/stats";
import css from "../AccountStats.module.css";
import { Heading } from "./StatsHeading";

export function StatsAccuracy({ all, games, side }: { all: Game[]; games: Game[]; side: string }) {
  const { t } = useTranslation();
  const { data, error } = useSWR(
    ["accountAccuracy", all.map((g) => g.report_hash)],
    () => reportAccuracies(all),
    { revalidateOnFocus: false },
  );
  const rows = side === "all" ? ["all", "white", "black"] : [side];
  return (
    <Paper withBorder className={css.card}>
      <Heading icon={<IconTargetArrow />}>
        {t("Stats.Accuracy")}
        <Tooltip multiline w={285} label={t("Stats.AccuracyHint")}>
          <IconInfoCircle size={16} tabIndex={0} />
        </Tooltip>
      </Heading>
      {error ? (
        <small>{t("Home.Databases.ErrorLoading", { error: String(error) })}</small>
      ) : (
        <div className={rows.length === 1 ? undefined : css.trio}>
          {rows.map((color) => {
            const subset =
              color === "all"
                ? games
                : games.filter((g) => g.is_player_white === (color === "white"));
            const stats = data ? averageAccuracy(subset, data) : null;
            return (
              <div key={color}>
                <Group justify="space-between" gap={4} mb={6}>
                  <small>
                    {color === "all"
                      ? t("Stats.Overall")
                      : color === "white"
                        ? t("Home.Personal.AsWhite")
                        : t("Home.Personal.AsBlack")}{" "}
                    · {stats?.count ?? "…"}/{subset.length}
                  </small>
                  <b>{stats?.average == null ? "—" : stats.average.toFixed(1) + "%"}</b>
                </Group>
                <Progress
                  size="sm"
                  value={stats?.average ?? 0}
                  color={color === "all" ? undefined : color === "white" ? "gray.2" : "gray.6"}
                />
              </div>
            );
          })}
        </div>
      )}
      {data && !games.some((g) => g.report_hash && data.has(g.report_hash)) && (
        <small>{t("Stats.AccuracyHint")}</small>
      )}
    </Paper>
  );
}
