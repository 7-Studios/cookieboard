"use no memo";
import { AppShellSection, Loader, Tooltip, UnstyledButton } from "@mantine/core";
import {
  type Icon,
  IconChevronLeft,
  IconChevronRight,
  IconBarbell,
  IconChartBar,
  IconChess,
  IconCpu,
  IconDownload,
  IconFiles,
  IconHome,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconPuzzle,
  IconPlayerPlay,
  IconSettings,
  IconUserCircle,
} from "@tabler/icons-react";
import {
  Link,
  useCanGoBack,
  useMatchRoute,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import cx from "clsx";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { activeTabAtom, currentTabAtom, sidebarCollapsedAtom, tabsAtom } from "@/state/atoms";
import { createTab, type Tab } from "@/utils/tabs";
import { useAppUpdate } from "@/utils/useAppUpdate";
import { CookieBoardLogo } from "./CookieBoardLogo";
import { isManagingAccounts } from "./home/accountsView";
import { IconBoard } from "./icons/IconBoard";
import { useOpenHome } from "./tabs/useOpenHome";
import classes from "./Sidebar.module.css";

type NavIcon = Icon | typeof IconBoard;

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
  active,
  search,
}: {
  url: string;
  search?: Record<string, string>;
  icon: NavIcon;
  label: string;
  collapsed: boolean;
  /** Defaults to whether the page at `url` is open. */
  active?: boolean;
}) {
  const match = useMatchRoute();
  const current = active ?? match({ to: url, fuzzy: true }) !== false;
  return (
    <NavTooltip label={label} collapsed={collapsed}>
      <Link
        to={url}
        search={search}
        aria-label={label}
        className={cx(classes.link, { [classes.active]: current })}
      >
        <Icon className={classes.icon} size={22} stroke={1.8} />
        {!collapsed && <span className={classes.label}>{label}</span>}
      </Link>
    </NavTooltip>
  );
}

function NavAction({
  icon: Icon,
  label,
  collapsed,
  active = false,
  onClick,
}: {
  icon: NavIcon;
  label: string;
  collapsed: boolean;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <NavTooltip label={label} collapsed={collapsed}>
      <UnstyledButton
        aria-label={label}
        className={cx(classes.link, { [classes.active]: active })}
        onClick={onClick}
      >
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

/** The area the open page or tab belongs to. */
function useActiveArea(): "home" | "analyze" | "play" | "games" | "train" | null {
  const match = useMatchRoute();
  const tab = useAtomValue(currentTabAtom);
  if (match({ to: "/games" }) || match({ to: "/databases", fuzzy: true })) return "games";
  if (!match({ to: "/" })) return null;
  switch (tab?.type) {
    case "new":
      return "home";
    case "play":
      return "play";
    case "train":
      return "train";
    case "analysis":
      // A game opened from the list stays under Games.
      return tab.gameOrigin.kind === "database" ? "games" : "analyze";
    default:
      return null;
  }
}

/** `brand`: show the logo here; off when the title bar above already has it. */
export function SideBar({ brand }: { brand: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useAtom(sidebarCollapsedAtom);
  const tabs = useAtomValue(tabsAtom);
  const setTabs = useSetAtom(tabsAtom);
  const [activeTab, setActiveTab] = useAtom(activeTabAtom);
  const openHome = useOpenHome();
  const area = useActiveArea();
  const match = useMatchRoute();
  // Both live at /accounts; the search says which one is open.
  const managing = useRouterState({
    select: ({ location }) => isManagingAccounts((location.search as { view?: string }).view),
  });
  const onAccounts = match({ to: "/accounts" }) !== false;

  /** Goes to an open tab of this kind (the active one, else the last one) or opens a new one. */
  const openTab = (type: "analysis" | "train" | "play", name: string) => {
    void navigate({ to: "/" });
    const fits = (tab: Tab) =>
      tab.type === type && (type !== "analysis" || tab.gameOrigin.kind !== "database");
    const open =
      tabs.find((tab) => tab.value === activeTab && fits(tab)) ??
      tabs.filter((tab) => fits(tab)).at(-1);
    if (open) setActiveTab(open.value);
    else void createTab({ tab: { name, type }, setTabs, setActiveTab });
  };

  return (
    <div className={cx(classes.root, { [classes.collapsed]: collapsed })}>
      {brand && (
        <AppShellSection>
          <Link to="/" onClick={openHome} className={classes.brand} aria-label="CookieBoard">
            <CookieBoardLogo size={collapsed ? 34 : 32} />
            {!collapsed && <span className={classes.brandName}>CookieBoard</span>}
          </Link>
        </AppShellSection>
      )}

      <AppShellSection grow className={classes.nav}>
        <HistoryButtons collapsed={collapsed} />
        <NavAction
          icon={IconHome}
          label={t("SideBar.Home")}
          collapsed={collapsed}
          active={area === "home"}
          onClick={openHome}
        />
        <NavAction
          icon={IconBoard}
          label={t("SideBar.Board")}
          collapsed={collapsed}
          active={area === "analyze"}
          onClick={() => openTab("analysis", t("Home.Card.AnalysisBoard.Title"))}
        />
        <NavAction
          icon={IconPlayerPlay}
          label={t("SideBar.Play")}
          collapsed={collapsed}
          active={area === "play"}
          onClick={() => openTab("play", t("Home.NewGame"))}
        />
        <NavAction
          icon={IconBarbell}
          label={t("SideBar.Train")}
          collapsed={collapsed}
          active={area === "train"}
          onClick={() => openTab("train", t("Train.TabName"))}
        />
        <NavLink
          url="/practice"
          icon={IconPuzzle}
          label={t("SideBar.Puzzles")}
          collapsed={collapsed}
        />
        <NavLink
          url="/accounts"
          search={{}}
          icon={IconChartBar}
          label={t("SideBar.Stats")}
          collapsed={collapsed}
          active={onAccounts && !managing}
        />
      </AppShellSection>

      <AppShellSection className={classes.library}>
        {!collapsed && <span className={classes.heading}>{t("SideBar.Library")}</span>}
        <NavLink
          url="/games"
          icon={IconChess}
          label={t("SideBar.Games")}
          collapsed={collapsed}
          active={area === "games"}
        />
        <NavLink url="/files" icon={IconFiles} label={t("SideBar.Files")} collapsed={collapsed} />
        <NavLink url="/engines" icon={IconCpu} label={t("SideBar.Engines")} collapsed={collapsed} />
      </AppShellSection>

      <AppShellSection className={classes.footer}>
        <UpdateButton collapsed={collapsed} />
        <NavLink
          url="/accounts"
          search={{ view: "manage" }}
          icon={IconUserCircle}
          label={t("SideBar.Accounts")}
          collapsed={collapsed}
          active={onAccounts && managing}
        />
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
