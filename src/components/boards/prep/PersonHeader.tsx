import { Avatar } from "@mantine/core";
import type { ReactNode } from "react";
import { useAvatar } from "@/utils/accounts/avatars";
import css from "./prep.module.css";

/** Whose profile it is: picture, name, a line of details and, at the right, what fits. */
export function PersonHeader({
  player,
  site,
  name,
  details,
  children,
}: {
  player: string;
  site: string;
  /** In place of the plain name, such as a menu to pick another one. */
  name?: ReactNode;
  details: string;
  children?: ReactNode;
}) {
  const url = useAvatar(player, site === "Chess.com");
  return (
    <div className={css.person}>
      <Avatar className={css.avatar} src={url} size={44} radius="sm" color="caramel" alt="">
        {player[0]?.toUpperCase()}
      </Avatar>
      <div className={css.personText}>
        {name ?? (
          <div className={css.name} title={player}>
            {player}
          </div>
        )}
        <div className={css.quiet}>{details}</div>
      </div>
      {children}
    </div>
  );
}
