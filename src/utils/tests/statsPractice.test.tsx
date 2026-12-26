import { MantineProvider } from "@mantine/core";
import { createStore, Provider } from "jotai";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { StatsPractice } from "@/components/home/PersonalCardPanels/StatsPractice";
import { errorKey, solvedErrorsAtom } from "@/utils/accounts/practice";
import type { Example } from "@/utils/accounts/weaknesses";
import { playMoveSound } from "@/utils/sound";

let board: { fen: string; movable: { events: { after: (a: string, b: string) => void } } };
vi.mock("@/chessground/Chessground", () => ({
  Chessground: (props: typeof board) => {
    board = props;
    return null;
  },
}));
vi.mock("@/utils/sound", () => ({ playMoveSound: vi.fn<() => void>() }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const fen = "rnbqkbnr/pppp1ppp/8/4p3/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 2";
const error = (hash: string, at: number) =>
  ({
    game: { report_hash: hash, at, clocks: [], opponent: "Rival", date: "2026-12-23" },
    ply: 3,
    fen,
    san: "a3",
    best: "f3e5",
    bestSan: "Nxe5",
    kind: "blunder",
    winBefore: 80,
    winAfter: 40,
  }) as unknown as Example;
const drop = (from: string, to: string) => act(() => board.movable.events.after(from, to));

const buttons = (label: string) =>
  [...document.querySelectorAll("button")].filter(
    (b) => b.textContent === label || b.ariaLabel === label,
  );
const click = (label: string) => act(() => buttons(label)[0].click());

let root: Root;
let store: ReturnType<typeof createStore>;
const show = (pool: Example[]) =>
  act(() =>
    root.render(
      <Provider store={store}>
        <MantineProvider env="test">
          <StatsPractice pool={pool} onClose={() => {}} onOpen={() => {}} />
        </MantineProvider>
      </Provider>,
    ),
  );
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  localStorage.clear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  store = createStore();
  vi.useFakeTimers();
  vi.mocked(playMoveSound).mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("moves sound, a wrong one goes back, and the right one is remembered as solved", () => {
  const first = error("a", 1);
  show([first]);
  drop("a2", "a3");
  expect(playMoveSound).toHaveBeenLastCalledWith("a3", { live: true });
  expect(board.fen).not.toBe(fen);
  act(() => void vi.advanceTimersByTime(1000));
  expect(board.fen).toBe(fen);
  expect(store.get(solvedErrorsAtom)).toEqual({});
  drop("f3", "e5");
  expect(playMoveSound).toHaveBeenLastCalledWith("Nxe5", { live: true });
  expect(store.get(solvedErrorsAtom)[errorKey(first)]).toBeGreaterThan(0);
});

test("seeing the answer doesn't solve the position, and new errors join the next list", () => {
  show([error("a", 1)]);
  click("Weak.Practice.Show");
  expect(store.get(solvedErrorsAtom)).toEqual({});
  // A game analysed meanwhile adds an error; the list on screen stays.
  show([error("a", 1), error("b", 2)]);
  expect(buttons("Weak.Practice.Position")).toHaveLength(1);
  click("Weak.Practice.Next");
  expect(document.body.textContent).toContain("Weak.Practice.OneFresh");
  click("Weak.Practice.More");
  expect(buttons("Weak.Practice.Position")).toHaveLength(2);
});

test("a position can be tried again after a wrong move, the answer or the solution", () => {
  const first = error("a", 1);
  show([first]);
  drop("a2", "a3");
  click("Weak.Practice.Retry");
  expect(board.fen).toBe(fen);
  click("Weak.Practice.Show");
  click("Weak.Practice.Retry");
  drop("f3", "e5");
  expect(store.get(solvedErrorsAtom)[errorKey(first)]).toBeGreaterThan(0);
  expect(board.fen).not.toBe(fen);
  click("Weak.Practice.Retry");
  expect(board.fen).toBe(fen);
  // Seeing the answer now doesn't take the solution back.
  click("Weak.Practice.Show");
  expect(document.querySelector('[data-mark="solved"]')).not.toBeNull();
});
