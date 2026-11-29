import { useTranslation } from "react-i18next";
import type { Classification } from "@/utils/classification/types";
import { classificationIconUrl } from "@/utils/packs/classification";

/** Round Game Review icon from the active classification icon pack. */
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
    <img
      src={classificationIconUrl(classification)}
      width={size}
      height={size}
      alt={label}
      title={title ? label : undefined}
      draggable={false}
      style={{ flexShrink: 0, display: "block" }}
    />
  );
}
