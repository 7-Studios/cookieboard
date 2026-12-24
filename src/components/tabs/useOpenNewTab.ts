import { useAtomValue, useSetAtom } from "jotai";
import { useTranslation } from "react-i18next";
import { activeTabAtom, tabsAtom } from "@/state/atoms";
import { createTab } from "@/utils/tabs";

/** Shows the New tab screen: the one already open, or another one. For links to "/". */
export function useOpenNewTab() {
    const { t } = useTranslation();
    const tabs = useAtomValue(tabsAtom);
    const setTabs = useSetAtom(tabsAtom);
    const setActiveTab = useSetAtom(activeTabAtom);
    return () => {
        const open = tabs.find((tab) => tab.type === "new");
        if (open) setActiveTab(open.value);
        else void createTab({ tab: { name: t("Tab.NewTab"), type: "new" }, setTabs, setActiveTab });
    };
}
