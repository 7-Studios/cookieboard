"use no memo";
import { AppShellSection, Loader, Tooltip, UnstyledButton } from "@mantine/core";
import {
  type Icon,
  IconChevronLeft,
  IconChevronRight,
  IconBarbell,
  IconChess,
  IconCpu,
  IconDatabase,
  IconDownload,
  IconFiles,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconSettings,
  IconTrophy,
  IconUser,
} from "@tabler/icons-react";
import { Link, useCanGoBack, useMatchRoute, useNavigate, useRouter } from "@tanstack/react-router";
import cx from "clsx";
import { useAtom, useSetAtom } from "jotai";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { activeTabAtom, sidebarCollapsedAtom, tabsAtom } from "@/state/atoms";
import { createTab } from "@/utils/tabs";
import { useAppUpdate } from "@/utils/useAppUpdate";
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

/** Index of the current entry in the app's history, as TanStack's history stores it. */
function historyIndex(state: unknown): number {
  const index = (state as { __TSR_index?: number } | null)?.__TSR_index;
  return typeof index === "number" ? index : 0;
}

/** Back and forward through the pages already visited, like a browser (‹ ›). */
function HistoryButtons({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  // The history API can't tell whether there is a page ahead, so remember the
  // furthest entry reached: a new page drops everything after it.
  const [entries, setEntries] = useState(() => {
    const index = historyIndex(router.history.location.state);
    return { index, last: index };
  });
  useEffect(
    () =>
      router.history.subscribe(({ location, action }) => {
        const index = historyIndex(location.state);
        setEntries((current) => ({
          index,
          last: action.type === "PUSH" ? index : Math.max(current.last, index),
        }));
      }),
    [router],
  );
  const canGoForward = entries.index < entries.last;
  // The mouse's back and forward buttons work everywhere too.
  useEffect(() => {
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3 && router.history.canGoBack()) {
        e.preventDefault();
        router.history.back();
      } else if (e.button === 4) {
        e.preventDefault();
        router.history.forward();
      }
    };
    window.addEventListener("mouseup", onMouse);
    return () => window.removeEventListener("mouseup", onMouse);
  }, [router]);
  const size = collapsed ? 18 : 22;
  return (
    <div className={classes.history}>
      <Tooltip label={t("SideBar.Back")} position="right" openDelay={150}>
        <UnstyledButton
          aria-label={t("SideBar.Back")}
          className={cx(classes.link, classes.historyButton)}
          disabled={!canGoBack}
          onClick={() => router.history.back()}
        >
          <IconChevronLeft className={classes.icon} size={size} stroke={2} />
        </UnstyledButton>
      </Tooltip>
      <Tooltip label={t("SideBar.Forward")} position="right" openDelay={150}>
        <UnstyledButton
          aria-label={t("SideBar.Forward")}
          className={cx(classes.link, classes.historyButton)}
          disabled={!canGoForward}
          onClick={() => router.history.forward()}
        >
          <IconChevronRight className={classes.icon} size={size} stroke={2} />
        </UnstyledButton>
      </Tooltip>
    </div>
  );
}

function UpdateButton({ collapsed }: { collapsed: boolean }) {
  const { t } = useTranslation();
  const { update, progress, install } = useAppUpdate();
  if (!update) return null;

  const downloading = progress !== null;
  const label = downloading
    ? t("SideBar.Updating", { percent: Math.round(progress * 100) })
    : t("SideBar.Update", { version: update.version });

  return (
    <Tooltip label={label} position="right" openDelay={150}>
      <UnstyledButton
        aria-label={label}
        className={cx(classes.link, classes.update)}
        onClick={install}
        disabled={downloading}
      >
        <span className={cx(classes.updateBadge, { [classes.pulse]: !downloading })}>
          {downloading ? (
            <Loader size={14} color="white" />
          ) : (
            <IconDownload size={16} stroke={2.4} color="white" />
          )}
        </span>
        {!collapsed && <span className={classes.label}>{label}</span>}
      </UnstyledButton>
    </Tooltip>
  );
}

export function SideBar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const match = useMatchRoute();
  const [collapsed, setCollapsed] = useAtom(sidebarCollapsedAtom);
  const [tabs, setTabs] = useAtom(tabsAtom);
  const setActiveTab = useSetAtom(activeTabAtom);

  const gamesActive =
    match({ to: "/files", fuzzy: true }) !== false ||
    match({ to: "/databases", fuzzy: true }) !== false;

  const openTrain = () => {
    navigate({ to: "/" });
    // One Train tab: clicking Train again goes back to it.
    const open = tabs.find((tab) => tab.type === "train");
    if (open) {
      setActiveTab(open.value);
      return;
    }
    createTab({
      tab: { name: t("Train.TabName"), type: "train" },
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
        <HistoryButtons collapsed={collapsed} />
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
          icon={IconBarbell}
          label={t("SideBar.Train")}
          collapsed={collapsed}
          onClick={openTrain}
        />
        <NavLink
          url="/accounts"
          icon={IconUser}
          label={t("SideBar.Accounts")}
          collapsed={collapsed}
        />
      </AppShellSection>

      <AppShellSection className={classes.footer}>
        <UpdateButton collapsed={collapsed} />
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
