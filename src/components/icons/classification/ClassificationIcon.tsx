import { useTranslation } from "react-i18next";
import type { Classification } from "@/utils/classification/types";
import { classificationSvgContent } from "./glyphs";

export function ClassificationIcon({
  classification,
  size = 16,
  title = true,
}: {
  classification: Classification;
  size?: number;
  title?: boolean;
}) {
  const { t } = useTranslation();
  const label = t(`Classification.${classification}`);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-label={label}
      style={{ flexShrink: 0, display: "block" }}
    >
      {title && <title>{label}</title>}
      <g dangerouslySetInnerHTML={{ __html: classificationSvgContent(classification) }} />
    </svg>
  );
}
