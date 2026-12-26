import type { practiceProgress } from "@/utils/accounts/practice";
import styles from "./StatsPractice.module.css";

/** Learned errors, then the ones in review, over all of them. */
export function PracticeTrack({
  progress: { learned, reviewing, total },
}: {
  progress: ReturnType<typeof practiceProgress>;
}) {
  const share = (n: number) => `${total ? (n / total) * 100 : 0}%`;
  return (
    <div className={styles.track}>
      <div style={{ width: share(learned) }} />
      <div data-reviewing style={{ width: share(reviewing) }} />
    </div>
  );
}
