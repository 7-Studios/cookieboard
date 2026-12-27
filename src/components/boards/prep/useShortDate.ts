import { useTranslation } from "react-i18next";

/** Writes a PGN date (YYYY.MM.DD) as the app's language does. */
export function useShortDate() {
    const { i18n } = useTranslation();
    return (date: string) =>
        new Date(date.replaceAll(".", "-") + "T12:00:00").toLocaleDateString(i18n.language, {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
}
