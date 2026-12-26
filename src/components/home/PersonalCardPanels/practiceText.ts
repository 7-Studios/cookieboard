import type { Role } from "chessops";
import { useTranslation } from "react-i18next";
import { daysLeft, type Review } from "@/utils/accounts/practice";
import type { Reason } from "@/utils/accounts/practiceLines";

/** When solved errors come back, in words. */
export function useReviewText() {
    const { t } = useTranslation();
    return {
        /** What happens to one error just solved. */
        after(review: Review | undefined) {
            const days = review && daysLeft(review);
            if (days == null) return t("Weak.Review.Learned");
            return days <= 1 ? t("Weak.Review.Tomorrow") : t("Weak.Review.InDays", { n: days });
        },
        /** The next review of a pool, given as days from now. */
        next(days: number | null) {
            if (days === null) return "";
            return days <= 1
                ? t("Weak.Review.NextTomorrow")
                : t("Weak.Review.NextInDays", { n: days });
        },
    };
}

/** Why an error was one, in a sentence. "other" has none of its own. */
export function useWhyText() {
    const { t } = useTranslation();
    const pieces = (roles: Role[]) => {
        const names = [...new Set(roles)].map((role) => {
            const n = roles.filter((r) => r === role).length;
            return n === 1 ? t(`Weak.Piece.${role}`) : t(`Weak.Pieces.${role}`, { n });
        });
        return names.reduce((list, name, i) =>
            i === names.length - 1 ? t("Weak.Why.And", { list, name }) : `${list}, ${name}`,
        );
    };
    return (reason: Reason, move: string) => {
        switch (reason.kind) {
            case "allowsMate":
                return reason.moves === 1
                    ? t("Weak.Why.AllowsMateNow")
                    : t("Weak.Why.AllowsMate", { n: reason.moves });
            case "missesMate":
                return reason.moves === 1
                    ? t("Weak.Why.MissesMateNow", { move })
                    : t("Weak.Why.MissesMate", { move, n: reason.moves });
            case "loses":
            case "misses": {
                const { lost, won } = reason.trade;
                const [main, other] = reason.kind === "loses" ? [lost, won] : [won, lost];
                const key = reason.kind === "loses" ? "Loses" : "Misses";
                return other.length
                    ? t(`Weak.Why.${key}For`, { move, main: pieces(main), other: pieces(other) })
                    : t(`Weak.Why.${key}`, { move, main: pieces(main) });
            }
            case "other":
                return null;
        }
    };
}
