"use no memo";
import { AppShellSection, Tooltip, UnstyledButton } from "@mantine/core";
import {
  type Icon,
  IconChess,
  IconCpu,
  IconDatabase,
  IconFiles,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconPuzzle,
  IconSettings,
  IconTrophy,
  IconUser,
} from "@tabler/icons-react";
import { Link, useMatchRoute, useNavigate } from "@tanstack/react-router";
import cx from "clsx";
import { useAtom, useSetAtom } from "jotai";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { activeTabAtom, sidebarCollapsedAtom, tabsAtom } from "@/state/atoms";
import { createTab } from "@/utils/tabs";
import { CookieBoardLogo } from "./CookieBoardLogo";
import classes from "./Sidebar.module.css";

function NavTooltip({
  label,
  collapsed,
  children,
}: {
  label: string;
  collapsed: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip label={label} position="right" disabled={!collapsed} openDelay={150}>
      {children}
    </Tooltip>
  );
}

function NavLink({
  url,
  icon: Icon,
  label,
  collapsed,
  nested = false,
  activeUrls,
}: {
  url: string;
  icon: Icon;
  label: string;
  collapsed: boolean;
  nested?: boolean;
  activeUrls?: string[];
}) {
  const match = useMatchRoute();
  const active = (activeUrls ?? [url]).some((u) => match({ to: u, fuzzy: u !== "/" }) !== false);
  return (
    <NavTooltip label={label} collapsed={collapsed}>
      <Link
        to={url}
        aria-label={label}
        className={cx(classes.link, {
          [classes.active]: active,
          [classes.nested]: nested && !collapsed,
        })}
      >
        <Icon className={classes.icon} size={nested && !collapsed ? 18 : 22} stroke={1.8} />
        {!collapsed && <span className={classes.label}>{label}</span>}
      </Link>
    </NavTooltip>
  );
}

function NavAction({
  icon: Icon,
  label,
  collapsed,
  onClick,
}: {
  icon: Icon;
  label: string;
  collapsed: boolean;
  onClick: () => void;
}) {
  return (
    <NavTooltip label={label} collapsed={collapsed}>
      <UnstyledButton aria-label={label} className={classes.link} onClick={onClick}>
        <Icon className={classes.icon} size={22} stroke={1.8} />
        {!collapsed && <span className={classes.label}>{label}</span>}
      </UnstyledButton>
    </NavTooltip>
  );
}

export function SideBar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const match = useMatchRoute();
  const [collapsed, setCollapsed] = useAtom(sidebarCollapsedAtom);
  const setTabs = useSetAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);

  const gamesActive =
    match({ to: "/files", fuzzy: true }) !== false ||
    match({ to: "/databases", fuzzy: true }) !== false;

  const openPuzzles = () => {
    navigate({ to: "/" });
    createTab({
      tab: { name: t("Home.PuzzleTraining"), type: "puzzles" },
      setTabs,
      setActiveTab,
    });
  };

  return (
    <div className={cx(classes.root, { [classes.collapsed]: collapsed })}>
      <AppShellSection>
        <Link to="/" className={classes.brand} aria-label="CookieBoard">
          <CookieBoardLogo size={collapsed ? 34 : 32} />
          {!collapsed && <span className={classes.brandName}>CookieBoard</span>}
        </Link>
      </AppShellSection>

      <AppShellSection grow className={classes.nav}>
        <NavLink url="/" icon={IconChess} label={t("SideBar.Analyze")} collapsed={collapsed} />

        {collapsed ? (
          <>
            <NavLink url="/files" icon={IconFiles} label={t("SideBar.Files")} collapsed />
            <NavLink
              url="/databases"
              icon={IconDatabase}
              label={t("SideBar.Databases")}
              collapsed
            />
          </>
        ) : (
          <>
            <Link to="/files" className={cx(classes.link, { [classes.activeGroup]: gamesActive })}>
              <IconTrophy className={classes.icon} size={22} stroke={1.8} />
              <span className={classes.label}>{t("SideBar.Games")}</span>
            </Link>
            <NavLink
              url="/files"
              icon={IconFiles}
              label={t("SideBar.Files")}
              collapsed={false}
              nested
            />
            <NavLink
              url="/databases"
              icon={IconDatabase}
              label={t("SideBar.Databases")}
              collapsed={false}
              nested
            />
          </>
        )}

        <NavLink url="/engines" icon={IconCpu} label={t("SideBar.Engines")} collapsed={collapsed} />
        <NavAction
          icon={IconPuzzle}
          label={t("SideBar.Puzzles")}
          collapsed={collapsed}
          onClick={openPuzzles}
        />
        <NavLink
          url="/accounts"
          icon={IconUser}
          label={t("SideBar.Accounts")}
          collapsed={collapsed}
        />
      </AppShellSection>

      <AppShellSection className={classes.footer}>
        <NavLink
          url="/settings"
          icon={IconSettings}
          label={t("SideBar.Settings")}
          collapsed={collapsed}
        />
        <NavAction
          icon={collapsed ? IconLayoutSidebarLeftExpand : IconLayoutSidebarLeftCollapse}
          label={collapsed ? t("SideBar.Expand") : t("SideBar.Collapse")}
          collapsed={collapsed}
          onClick={() => setCollapsed((prev) => !prev)}
        />
      </AppShellSection>
    </div>
  );
}
