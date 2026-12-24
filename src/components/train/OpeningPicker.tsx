import { Button, Group, SegmentedControl, Text, UnstyledButton } from "@mantine/core";
import { IconChevronDown, IconChevronRight, IconPlayerPlay } from "@tabler/icons-react";
import type { Color } from "chessops";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PanelContent, PanelScroll } from "@/components/boards/BoardPanel";
import { formatLine, OPENING_LEVELS, type OpeningLevel } from "@/utils/openingTrainer";
import {
  BASE_VARIATION,
  findTrainVariation,
  RANDOM_VARIATION,
  TRAIN_OPENINGS,
  type TrainOpening,
} from "@/utils/trainOpenings";
import PieceComponent from "../common/Piece";
import classes from "./OpeningPicker.module.css";

/** Finished sessions and best accuracy per opening and per "opening/variation". */
export type OpeningProgress = Record<string, { sessions: number; best: number | null }>;

/** Choosing what to train: a side, an opening, one of its variations and the level. */
export function OpeningPicker({
  opening,
  choice,
  level,
  progress,
  disabled,
  onOpening,
  onChoice,
  onLevel,
  onStart,
}: {
  opening: TrainOpening;
  /** A variation id, BASE_VARIATION or RANDOM_VARIATION. */
  choice: string;
  level: OpeningLevel;
  progress: OpeningProgress;
  disabled: boolean;
  onOpening: (id: string) => void;
  onChoice: (choice: string) => void;
  onLevel: (level: OpeningLevel) => void;
  onStart: () => void;
}) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);
  const openings = TRAIN_OPENINGS.filter((o) => o.side === opening.side);

  const openingName = (o: TrainOpening) => t(`Train.Opening.${o.id}`, { defaultValue: o.name });
  const variation = findTrainVariation(opening, choice);
  const choices = [
    {
      id: BASE_VARIATION,
      name: t("Train.Openings.MainLine"),
      description: t("Train.Openings.BaseModeDesc"),
    },
    ...opening.variations.map((v) => ({
      id: v.id,
      name: t(`Train.Variation.${opening.id}.${v.id}`, { defaultValue: v.name }),
      description: t(`Train.Variation.${opening.id}.${v.id}.Desc`, {
        defaultValue: v.description,
      }),
    })),
    ...(opening.variations.length > 0
      ? [
          {
            id: RANDOM_VARIATION,
            name: t("Train.Openings.Surprise"),
            description: t("Train.Openings.RandomVariationDesc"),
          },
        ]
      : []),
  ];
  const selected = choices.find((c) => c.id === choice) ?? choices[0];

  const result = (id: string) => {
    if (id === RANDOM_VARIATION) return null;
    const done = progress[`${opening.id}/${id}`];
    if (!done) return <span className={classes.meta}>{t("Train.Openings.New")}</span>;
    return done.best === null ? (
      <span className={classes.meta}>
        {t("Train.Openings.Progress.Sessions", { count: done.sessions })}
      </span>
    ) : (
      <span className={classes.best}>
        {t("Train.Openings.BestScore", { best: Math.round(done.best) })}
      </span>
    );
  };

  const setSide = (side: Color) => {
    if (side === opening.side) return;
    const first = TRAIN_OPENINGS.find((o) => o.side === side);
    if (first) onOpening(first.id);
    setCollapsed(false);
  };

  return (
    <PanelContent only>
      <div className={classes.sides}>
        {(["white", "black"] as const).map((side) => (
          <UnstyledButton
            key={side}
            className={classes.side}
            data-active={opening.side === side || undefined}
            aria-pressed={opening.side === side}
            onClick={() => setSide(side)}
          >
            <span className={classes.piece} data-dark={side === "black" || undefined}>
              <PieceComponent piece={{ role: "knight", color: side }} size={24} />
            </span>
            {t(side === "white" ? "Train.Openings.AsWhite" : "Train.Openings.AsBlack")}
          </UnstyledButton>
        ))}
      </div>
      <PanelScroll>
        {openings.map((o) => {
          const open = o.id === opening.id && !collapsed;
          return (
            <div key={o.id} className={classes.opening}>
              <UnstyledButton
                className={classes.head}
                aria-expanded={open}
                onClick={() => {
                  setCollapsed(open);
                  if (o.id !== opening.id) onOpening(o.id);
                }}
              >
                <div className={classes.text}>
                  <div className={classes.name}>{openingName(o)}</div>
                  <div className={classes.meta}>{formatLine(o.line)}</div>
                </div>
                <span className={classes.meta} style={{ whiteSpace: "nowrap" }}>
                  {t("Train.Openings.VariationCount", { count: o.variations.length })}
                </span>
                {open ? <IconChevronDown size={17} /> : <IconChevronRight size={17} />}
              </UnstyledButton>
              {open && (
                <div className={classes.choices} role="radiogroup" aria-label={openingName(o)}>
                  {choices.map((c) => (
                    <UnstyledButton
                      key={c.id}
                      className={classes.choice}
                      role="radio"
                      aria-checked={c.id === selected.id}
                      data-active={c.id === selected.id || undefined}
                      onClick={() => onChoice(c.id)}
                      onDoubleClick={disabled ? undefined : onStart}
                    >
                      <span className={classes.radio} />
                      <div className={classes.text}>
                        <div className={classes.name}>{c.name}</div>
                        {c.id === selected.id && (
                          <div className={classes.meta}>{c.description}</div>
                        )}
                      </div>
                      {result(c.id)}
                    </UnstyledButton>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </PanelScroll>
      <div className={classes.foot}>
        <Group gap="sm" wrap="nowrap">
          <Text size="sm" fw={600} c="dimmed" style={{ whiteSpace: "nowrap" }}>
            {t("Train.Openings.OpponentLevel")}
          </Text>
          <SegmentedControl
            flex={1}
            radius="xl"
            value={level}
            onChange={(v) => onLevel(v as OpeningLevel)}
            data={OPENING_LEVELS.map((l) => ({ value: l, label: t(`Train.Openings.Level.${l}`) }))}
          />
        </Group>
        <Button
          size="md"
          leftSection={<IconPlayerPlay size={18} />}
          disabled={disabled}
          onClick={onStart}
        >
          {t("Train.Openings.Start", { name: variation ? selected.name : openingName(opening) })}
        </Button>
      </div>
    </PanelContent>
  );
}
