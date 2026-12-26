import { Button } from "@mantine/core";
import { IconBarbell, IconRefresh } from "@tabler/icons-react";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { PRACTICE_SIZE, practiceProgress, reviewsAtom } from "@/utils/accounts/practice";
import type { Example } from "@/utils/accounts/weaknesses";
import { PracticeTrack } from "./PracticeTrack";
import { useReviewText } from "./practiceText";
import styles from "./StatsPractice.module.css";

/** How many errors of a pool are learned, with the button that trains the others. */
export function PracticeButton({
  pool,
  label,
  onStart,
}: {
  pool: Example[];
  /** Replaces "Train N positions". */
  label?: string;
  onStart: () => void;
}) {
  const { t } = useTranslation();
  const progress = practiceProgress(pool, useAtomValue(reviewsAtom));
  const reviewText = useReviewText();
  const { pending, due, learned, nextReview, total } = progress;
  if (!total) return null;
  const n = Math.min(pending.length, PRACTICE_SIZE);
  return (
    <div className={styles.launch}>
      <div className={styles.between}>
        <span data-done={n === 0 || undefined}>
          {n === 0
            ? reviewText.next(nextReview) || t("Weak.Practice.AllDone")
            : due > 0
              ? t("Weak.Review.Due", { n: due })
              : t("Weak.Practice.Learned")}
        </span>
        <b>{t("Weak.Practice.Of", { n: learned, total })}</b>
      </div>
      <PracticeTrack progress={progress} />
      <Button
        variant={n === 0 ? "default" : "light"}
        leftSection={n === 0 ? <IconRefresh size={17} /> : <IconBarbell size={17} />}
        onClick={onStart}
      >
        {n === 0
          ? t("Weak.Practice.ReviewDone")
          : (label ?? (n === 1 ? t("Stats.TrainPosition") : t("Stats.TrainPositions", { n })))}
      </Button>
    </div>
  );
}
