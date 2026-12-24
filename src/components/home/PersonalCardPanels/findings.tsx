import {
  IconAlertTriangle,
  IconArrowsExchange,
  IconArrowsSplit2,
  IconBook,
  IconChartLine,
  IconChess,
  IconChessKnight,
  IconCirclePlus,
  IconClock,
  IconCrown,
  IconFlame,
  IconLinkOff,
  IconPin,
  IconTarget,
  IconTrophy,
  type Icon,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { percent } from "@/utils/accounts/stats";
import type { Finding } from "@/utils/accounts/weaknesses";
import type { Theme } from "@/utils/reports/themes";

const fixed = (n: number) => n.toFixed(1);

export const THEME_ICONS: Record<Theme, Icon> = {
  allowedMate: IconCrown,
  missedMate: IconCrown,
  hanging: IconLinkOff,
  allowedFork: IconArrowsSplit2,
  missedFork: IconArrowsSplit2,
  missedPin: IconPin,
  missedMaterial: IconCirclePlus,
  badTrade: IconArrowsExchange,
  other: IconChess,
};

export function findingIcon(f: Finding): Icon {
  switch (f.kind) {
    case "phase":
      return IconChartLine;
    case "blunders":
      return IconAlertTriangle;
    case "misses":
      return IconTarget;
    case "theme":
      return THEME_ICONS[f.theme];
    case "tilt":
      return IconFlame;
    case "conversion":
      return IconTrophy;
    case "clock":
      return IconClock;
    case "color":
      return IconChessKnight;
    case "opening":
      return IconBook;
  }
}

/** The words for a weak point, shared by the Stats overview and the Weak points view. */
export function useFindingText() {
  const { t } = useTranslation();
  const phase = (p: string) => t("Weak.Phase." + p);
  const color = (c: string) =>
    c === "white" ? t("Home.Personal.AsWhite") : t("Home.Personal.AsBlack");
  const text = (f: Finding) => {
    switch (f.kind) {
      case "phase":
        return t("Weak.PhaseText", {
          phase: phase(f.phase),
          accuracy: fixed(f.accuracy),
          best: phase(f.best),
          bestAccuracy: fixed(f.bestAccuracy),
        });
      case "blunders":
        return t("Weak.BlundersText", { share: percent(f.share), perGame: fixed(f.perGame) });
      case "misses":
        return t("Weak.MissesText", { total: f.total, perGame: fixed(f.perGame) });
      case "theme":
        return t("Weak.ThemeText." + f.theme, { n: f.count, share: percent(f.share) });
      case "tilt":
        return t("Weak.TiltText", {
          errors: f.count,
          share: percent(f.share),
          afterBlunder: f.afterBlunder,
          context: f.context,
        });
      case "conversion":
        return t("Weak.ConversionText", { lost: f.lost, total: f.total });
      case "clock":
        return t("Weak.ClockText", { low: percent(f.low), normal: percent(f.normal) });
      case "color":
        return t("Weak.ColorText", {
          weak: color(f.weak),
          score: percent(f.score),
          other: percent(f.other),
        });
      case "opening":
        return t("Weak.OpeningText", {
          name: f.name,
          color: color(f.color).toLowerCase(),
          score: percent(f.score),
          games: f.games,
          average: percent(f.average),
        });
    }
  };
  /** Card title, big number and the line under it. */
  const headline = (f: Finding): [string, string, string] => {
    switch (f.kind) {
      case "phase":
        return [
          t("Weak.Name.phase", { phase: phase(f.phase) }),
          fixed(f.accuracy) + "%",
          t("Weak.Label.phase", { best: phase(f.best), accuracy: fixed(f.bestAccuracy) }),
        ];
      case "blunders":
        return [t("Weak.Name.blunders"), fixed(f.perGame), t("Weak.Label.blunders")];
      case "misses":
        return [t("Weak.Name.misses"), fixed(f.perGame), t("Weak.Label.misses")];
      case "theme":
        return [
          t("Weak.Theme." + f.theme),
          String(f.count),
          t("Weak.Label.theme", { share: percent(f.share) }),
        ];
      case "tilt":
        return [t("Weak.Name.tilt"), percent(f.share), t("Weak.Label.tilt", { n: f.count })];
      case "conversion":
        return [t("Weak.Name.conversion"), f.lost + "/" + f.total, t("Weak.Label.conversion")];
      case "clock":
        return [
          t("Weak.Name.clock"),
          percent(f.low),
          t("Weak.Label.clock", { normal: percent(f.normal) }),
        ];
      case "color":
        return [
          t("Weak.Name.color", { color: color(f.weak).toLowerCase() }),
          percent(f.score),
          t("Weak.Label.color", { other: percent(f.other) }),
        ];
      case "opening":
        return [
          f.name,
          percent(f.score),
          t("Weak.Label.opening", { n: f.games, average: percent(f.average) }),
        ];
    }
  };
  return { phase, text, headline };
}
