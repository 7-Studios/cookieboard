import { createStore } from "jotai";
import { expect, test } from "vitest";
import { tabsAtom } from "@/state/atoms";
import { createTab, HOME_TAB, type Tab } from "@/utils/tabs";

const board = { name: "Board", value: "b", type: "analysis", gameOrigin: { kind: "none" } } as Tab;

test("Home is always open and first, whatever is closed, dragged or opened", async () => {
    const store = createStore();
    expect(store.get(tabsAtom)).toEqual([HOME_TAB]);
    // New tab screens from before Home, wherever they are, become the one Home.
    store.set(tabsAtom, [board, { ...HOME_TAB, value: "old", name: "New Tab" }]);
    expect(store.get(tabsAtom)).toEqual([HOME_TAB, board]);
    store.set(tabsAtom, []);
    expect(store.get(tabsAtom)).toEqual([HOME_TAB]);
    let active: unknown;
    const id = await createTab({
        tab: { name: "Game", type: "play" },
        setTabs: (tabs) => store.set(tabsAtom, tabs),
        setActiveTab: (tab) => (active = tab),
    });
    expect(active).toBe(id);
    expect(store.get(tabsAtom).map((tab) => tab.value)).toEqual(["home", id]);
});
