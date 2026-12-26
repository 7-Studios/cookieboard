import { useNavigate } from "@tanstack/react-router";
import { useSetAtom } from "jotai";
import { useCallback } from "react";
import { activeTabAtom } from "@/state/atoms";
import { HOME_TAB } from "@/utils/tabs";

/** Shows Home, where games, boards and training are started. */
export function useOpenHome() {
    const setActiveTab = useSetAtom(activeTabAtom);
    const navigate = useNavigate();
    return useCallback(() => {
        void navigate({ to: "/" });
        setActiveTab(HOME_TAB.value);
    }, [navigate, setActiveTab]);
}
