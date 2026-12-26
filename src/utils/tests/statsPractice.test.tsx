import { MantineProvider } from "@mantine/core";
import { createStore, Provider } from "jotai";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { StatsPractice } from "@/components/home/PersonalCardPanels/StatsPractice";
import { errorKey, reviewsAtom } from "@/utils/accounts/practice";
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
const saved = vi.hoisted(() => ({ report: null as unknown }));
vi.mock("@/utils/reports/files", () => ({
  reportFiles: async () => (saved.report ? ["report"] : []),
  readReport: async () => saved.report,
}));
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
  act(async () =>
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
  saved.report = null;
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

test("moves sound, a wrong one goes back, and the right one is remembered as solved", async () => {
  const first = error("a", 1);
  await show([first]);
  drop("a2", "a3");
  expect(playMoveSound).toHaveBeenLastCalledWith("a3", { live: true });
  expect(board.fen).not.toBe(fen);
  act(() => void vi.advanceTimersByTime(1000));
  expect(board.fen).toBe(fen);
  expect(store.get(reviewsAtom)).toEqual({});
  drop("f3", "e5");
  expect(playMoveSound).toHaveBeenLastCalledWith("Nxe5", { live: true });
  expect(store.get(reviewsAtom)[errorKey(first)].hits).toBe(1);
});

test("seeing the answer doesn't solve the position, and new errors join the next list", async () => {
  await show([error("a", 1)]);
  click("Weak.Practice.Show");
  expect(store.get(reviewsAtom)).toEqual({});
  // A game analysed meanwhile adds an error; the list on screen stays.
  await show([error("a", 1), error("b", 2)]);
  expect(buttons("Weak.Practice.Position")).toHaveLength(1);
  click("Weak.Practice.Next");
  expect(document.body.textContent).toContain("Weak.Practice.OneFresh");
  click("Weak.Practice.More");
  expect(buttons("Weak.Practice.Position")).toHaveLength(2);
});

test("a position can be tried again after a wrong move, the answer or the solution", async () => {
  const first = error("a", 1);
  await show([first]);
  drop("a2", "a3");
  click("Weak.Practice.Retry");
  expect(board.fen).toBe(fen);
  click("Weak.Practice.Show");
  click("Weak.Practice.Retry");
  drop("f3", "e5");
  expect(store.get(reviewsAtom)[errorKey(first)].hits).toBe(1);
  expect(board.fen).not.toBe(fen);
  click("Weak.Practice.Retry");
  expect(board.fen).toBe(fen);
  // Seeing the answer now doesn't take the solution back.
  click("Weak.Practice.Show");
  expect(document.querySelector('[data-mark="solved"]')).not.toBeNull();
});

test("a forced line goes on with the opponent's reply, and the error is explained on the board", async () => {
  // 1. Re8+ Rxe8 2. Rxe8# from here; the game's a3 let Black mate instead.
  const mate = "3r2k1/5ppp/8/8/8/8/4RPPP/4R1K1 w - - 0 1";
  const first = {
    ...error("mate", 1),
    ply: 1,
    fen: mate,
    uci: "h2h3",
    san: "h3",
    best: "e2e8",
    bestSan: "Re8+",
  };
  const line = (value: object, uciMoves: string[]) => ({ best: [{ score: { value }, uciMoves }] });
  saved.report = {
    classified: [{ uci: "h2h3", bestUci: "e2e8", ply: 1 }],
    analysis: [
      line({ type: "mate", value: 2 }, ["e2e8", "d8e8", "e1e8"]),
      line({ type: "cp", value: 0 }, ["g8f8"]),
    ],
  };
  await show([first]);
  drop("e2", "e8");
  expect(document.body.textContent).toContain("Weak.Practice.KeepGoing");
  act(() => void vi.advanceTimersByTime(1000));
  expect(playMoveSound).toHaveBeenLastCalledWith("Rxe8", { live: true });
  drop("e1", "e8");
  expect(document.body.textContent).toContain("Weak.Practice.LineDone");
  expect(document.body.textContent).toContain("Weak.Why.MissesMate");
  click("Weak.Why.Watch");
  act(() => void vi.advanceTimersByTime(1000));
  expect(playMoveSound).toHaveBeenLastCalledWith("Rxe8", { live: true });
  click("Weak.Why.Back");
  expect(board.fen).toContain("4R1k1");
});

test("once found, both sides move freely and the puzzle comes back as it was", async () => {
  await show([error("a", 1)]);
  expect(document.body.textContent).not.toContain("Weak.Free.Title");
  drop("f3", "e5");
  const solved = board.fen;
  drop("d7", "d6");
  expect(document.body.textContent).toContain("Weak.Free.Title");
  drop("e5", "f7");
  drop("e8", "f7");
  expect(playMoveSound).toHaveBeenLastCalledWith("Kxf7", { live: true });
  // From an earlier move of the line, another one replaces the rest.
  click("d6");
  drop("e5", "f3");
  expect(buttons("Nxf7")).toHaveLength(0);
  expect(buttons("Nf3")).toHaveLength(1);
  click("Weak.Free.Back");
  expect(board.fen).toBe(solved);
  expect(Object.keys(store.get(reviewsAtom))).toHaveLength(1);
});
