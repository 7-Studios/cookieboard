import { MantineProvider } from "@mantine/core";
import { Provider, createStore } from "jotai";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { test, expect, vi } from "vitest";
import { StatsTilt, tiltOverridesAtom } from "@/components/home/PersonalCardPanels/StatsTilt";
import { detectTilt } from "@/utils/accounts/tilt";
import type { Game } from "@/utils/accounts/stats";
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { resolvedLanguage: "en-US" } }),
}));
test("manual flags update the comparison and the flagged-games filter without deleting games", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  const store = createStore();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const games = ["Alpha", "Beta"].map(
    (opponent, i) =>
      ({
        opponent,
        at: 100 * i,
        utc_time: null,
        site: "Chess.com",
        file: "a",
        speed: "rapid",
        player: "P",
        date: "2026-01-01",
        time_control: "600",
        clocks: [],
        elapsed: null,
        report_hash: null,
        opening: null,
        opponent_elo: 1200,
        player_elo: 1150,
        is_player_white: true,
        result: i ? "Lost" : "Won",
      }) as Game,
  );
  const rows = detectTilt(games, new Map());
  try {
    await act(async () => {
      root.render(
        <Provider store={store}>
          <MantineProvider env="test">
            <StatsTilt rows={rows} />
          </MantineProvider>
        </Provider>,
      );
    });
    expect(host.textContent).toContain("Alpha");
    await act(async () => {
      store.set(tiltOverridesAtom, { [rows[1].key]: true });
    });
    expect(host.textContent).toContain("100%");
    const marked = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Tilt.Marked"),
    );
    expect(marked).toBeDefined();
    await act(async () => marked!.click());
    expect(host.textContent).not.toContain("Alpha");
    expect(host.textContent).toContain("Beta");
    expect(rows.length).toBe(2);
  } finally {
    await act(async () => root.unmount());
    localStorage.removeItem("tilt-overrides-v1");
    host.remove();
    vi.unstubAllGlobals();
  }
});
