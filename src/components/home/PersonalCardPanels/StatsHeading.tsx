import { Group } from "@mantine/core";
import type { ReactNode } from "react";
import css from "../AccountStats.module.css";
export function Heading({
  icon,
  children,
  extra,
}: {
  icon: ReactNode;
  children: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <Group justify="space-between" gap="xs">
      <h3 className={css.heading}>
        {icon}
        {children}
      </h3>
      {extra}
    </Group>
  );
}
