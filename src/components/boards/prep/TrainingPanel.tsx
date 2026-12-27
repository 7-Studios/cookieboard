import { Badge, CloseButton, Loader, Tooltip, UnstyledButton } from "@mantine/core";
import {
  IconArrowBackUp,
  IconBulb,
  IconEye,
  IconEyeOff,
  IconFlag,
  IconRefresh,
  IconX,
  IconZoomCheck,
  type TablerIcon,
} from "@tabler/icons-react";
import { useAtomValue } from "jotai";
import { useHotkeys } from "react-hotkeys-hook";
import { useTranslation } from "react-i18next";
import GameNotation from "@/components/common/GameNotation";
import MoveControls from "@/components/common/MoveControls";
import { PanelContent, PanelMoves } from "@/components/boards/BoardPanel";
import { keyMapAtom } from "@/state/keybinds";
import type { Training } from "@/state/training";
import type { ActiveHint } from "./useHints";
import { PersonHeader } from "./PersonHeader";
import { PositionInfo } from "./PositionInfo";
import css from "./prep.module.css";

export interface TrainingActions {
  hint: () => void;
  closeHint: () => void;
  takeBack: () => void;
  restart: () => void;
  toggleAids: () => void;
  analyze: () => void;
  end: () => void;
}

/** Beside the board during a game against a profile. */
export function TrainingPanel({
  training,
  hint,
  canHint,
  canTakeBack,
  fen,
  before,
  san,
  actions,
}: {
  training: Training;
  hint: ActiveHint | null;
  canHint: boolean;
  canTakeBack: boolean;
  fen: string;
  before: string | null;
  san: string | null;
  actions: TrainingActions;
}) {
  const { t } = useTranslation();
  const keyMap = useAtomValue(keyMapAtom);
  const assisted = training.mode === "assisted";
  const aids = assisted && !training.hidden;
  useHotkeys(keyMap.TRAINING_HINT.keys, actions.hint, { enabled: aids && canHint });
  useHotkeys(keyMap.TRAINING_AIDS.keys, actions.toggleAids, { enabled: assisted });
  useHotkeys(keyMap.TRAINING_RESTART.keys, actions.restart, { enabled: assisted });

  const hintLabel =
    hint?.level === 1
      ? t("Prep.Hint.Piece")
      : hint?.level === 2
        ? t("Prep.Hint.Move")
        : t("Prep.Hint.Ask");
  const tools: {
    id: string;
    short: string;
    label: string;
    key?: string;
    Icon: TablerIcon;
    run: () => void;
    disabled?: boolean;
    active?: boolean;
  }[] = assisted
    ? [
        {
          id: "hint",
          short: t("Prep.Tool.Hint"),
          label: hintLabel,
          key: keyMap.TRAINING_HINT.keys,
          Icon: IconBulb,
          run: actions.hint,
          disabled: !aids || !canHint || hint?.level === 3,
          active: !!hint,
        },
        {
          id: "back",
          short: t("Prep.Tool.Back"),
          label: t("Train.TakeBack"),
          key: keyMap.TAKE_BACK.keys,
          Icon: IconArrowBackUp,
          run: actions.takeBack,
          disabled: !canTakeBack,
        },
        {
          id: "restart",
          short: t("Train.Restart"),
          label: t("Prep.Tool.Restart"),
          key: keyMap.TRAINING_RESTART.keys,
          Icon: IconRefresh,
          run: actions.restart,
        },
        {
          id: "aids",
          short: t(training.hidden ? "Prep.Tool.Show" : "Prep.Tool.Hide"),
          label: t(training.hidden ? "Prep.Tool.ShowAids" : "Prep.Tool.HideAids"),
          key: keyMap.TRAINING_AIDS.keys,
          Icon: training.hidden ? IconEye : IconEyeOff,
          run: actions.toggleAids,
          active: training.hidden,
        },
        {
          id: "analyze",
          short: t("Prep.Tool.Analyze"),
          label: t("Prep.Tool.AnalyzePosition"),
          Icon: IconZoomCheck,
          run: actions.analyze,
        },
        {
          id: "end",
          short: t("Prep.Tool.End"),
          label: t("Prep.Tool.EndTraining"),
          Icon: IconX,
          run: actions.end,
        },
      ]
    : [
        {
          id: "resign",
          short: t("Play.Resign"),
          label: t("Play.Resign"),
          Icon: IconFlag,
          run: actions.end,
        },
      ];

  return (
    <>
      <PanelContent>
        <div className={css.info} data-hint={!!(aids && hint) || undefined}>
          <PersonHeader
            player={training.player}
            site={training.site}
            details={
              training.profile.rating
                ? t("Prep.Rating", { site: training.site, rating: training.profile.rating })
                : training.site
            }
          >
            <Badge
              tt="none"
              variant="light"
              color={aids ? "caramel" : "gray"}
              style={{ flex: "none" }}
            >
              {t(
                !assisted
                  ? "Prep.Mode.Simulation"
                  : training.hidden
                    ? "Prep.Badge.Hidden"
                    : "Prep.Badge.Assisted",
              )}
            </Badge>
          </PersonHeader>
          {aids && (
            <PositionInfo
              memory={training.memory}
              rivalWhite={training.rivalWhite}
              fen={fen}
              before={before}
              san={san}
            />
          )}
        </div>
      </PanelContent>
      <PanelMoves>
        <GameNotation topBar />
        <div className={css.stepper} data-hint={!!(aids && hint) || undefined}>
          <MoveControls readOnly />
        </div>
      </PanelMoves>
      {aids && hint && (
        <div className={css.hint} role="status">
          {hint.text ? <IconBulb size={20} /> : <Loader size={18} />}
          <div className={css.hintText}>
            <div>{hint.text ?? t("Prep.Hint.Thinking")}</div>
            {hint.reason && <div className={css.quiet}>{hint.reason}</div>}
            <div className={css.quiet}>{t("Prep.Hint.Level", { n: hint.level })}</div>
          </div>
          <CloseButton size="sm" aria-label={t("Prep.Hint.Close")} onClick={actions.closeHint} />
        </div>
      )}
      <div className={css.tools} role="toolbar" aria-label={t("Prep.Tools")}>
        {tools.map(({ id, short, label, key, Icon, run, disabled, active }) => (
          <Tooltip key={id} label={key ? `${label} (${key})` : label} openDelay={400}>
            <UnstyledButton
              className={css.tool}
              aria-label={label}
              data-active={active || undefined}
              disabled={disabled}
              onClick={run}
            >
              <Icon size={20} />
              <span>{short}</span>
            </UnstyledButton>
          </Tooltip>
        ))}
      </div>
    </>
  );
}
