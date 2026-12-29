import { MantineProvider } from "@mantine/core";
import { createStore, Provider } from "jotai";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { WarmupData } from "@/components/home/warmup/useWarmupData";
import { WarmupSession } from "@/components/home/warmup/WarmupSession";
import { reviewsAtom } from "@/utils/accounts/practice";
import { type Level, type WarmupPosition, type WarmupResult } from "@/utils/accounts/warmup";

let board: { fen: string; movable: { events: { after: (a: string, b: string) => void } } };
vi.mock("@/chessground/Chessground", () => ({
  Chessground: (props: typeof board) => {
    board = props;
    return null;
  },
}));
vi.mock("@/utils/sound", () => ({ playMoveSound: vi.fn<() => void>() }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const fen = "rnbqkbnr/pppp1ppp/8/4p3/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 2";
const position = (level: Level, id: string) =>
  ({
    key: `${id}:${level}`,
    level,
    kind: level === "decide" ? "single" : "free",
    fen,
    color: "white",
    best: "f3e5",
    bestSan: "Nxe5",
    alsoGood: null,
    last: null,
    mate: null,
    win: 80,
    played: { uci: "a2a3", san: "a3", winBefore: 80, winAfter: 40 },
    puzzle: `${id}`,
  }) as unknown as WarmupPosition;
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const drop = async (from: string, to: string) => {
  act(() => board.movable.events.after(from, to));
  // The answer is checked before it is shown.
  await wait(0);
};
const text = () => document.body.textContent ?? "";

let root: Root;
let store: ReturnType<typeof createStore>;
const onDone = vi.fn<(result: WarmupResult, missed: number) => void>();
const show = (data: Partial<WarmupData>) =>
  act(async () =>
    root.render(
      <Provider store={store}>
        <MantineProvider env="test">
          <WarmupSession
            data={{ games: 50, pool: [], openings: [], weakest: null, ...data }}
            onClose={() => {}}
            onDone={onDone}
          />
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
  onDone.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the levels follow each other, misses go to Puzzles, and the openings end the session", async () => {
  await show({
    pool: [position("wake", "a"), position("decide", "b")],
    openings: [
      {
        color: "white",
        name: "Scotch Game",
        moves: ["e2e4", "e7e5", "g1f3"].map((uci) => ({ uci, good: [uci] })),
      },
    ],
  });
  // A level without positions is left out, and each one starts by itself.
  expect(text()).toContain("Warmup.Intro.wake");
  expect(text()).not.toContain("Warmup.Stage.see");
  await wait(5200);
  await drop("f3", "e5");
  expect(text()).toContain("Warmup.Right");
  expect(store.get(reviewsAtom)).toEqual({});
  await wait(1000);
  expect(text()).toContain("Warmup.Intro.decide");
  await wait(5200);
  await drop("a2", "a3");
  expect(text()).toContain("Warmup.Wrong");
  expect(store.get(reviewsAtom).b.hits).toBe(0);
  await wait(3100);
  expect(text()).toContain("Warmup.Intro.opening");
  await wait(5200);
  expect(board.fen.startsWith(START)).toBe(true);
  await drop("e2", "e4");
  await wait(600);
  // Not the usual move: it is shown, and the line goes on.
  await drop("b1", "c3");
  expect(text()).toContain("Warmup.Opening.Other");
  await wait(2100);
  expect(onDone).not.toHaveBeenCalled();
  await wait(1100);
  expect(onDone).toHaveBeenCalledTimes(1);
  const [result, missed] = onDone.mock.calls[0];
  expect(result.scores).toEqual({
    wake: { right: 1, total: 1 },
    see: { right: 0, total: 0 },
    decide: { right: 0, total: 1 },
    opening: { right: 1, total: 2 },
  });
  expect(missed).toBe(1);
});

test("a level ends by the clock, after the position on the board is answered", async () => {
  await show({
    pool: [
      ...Array.from({ length: 99 }, (_, i) => position("wake", `w${i}`)),
      position("decide", "d"),
    ],
  });
  await wait(5200);
  let answered = 0;
  while (text().includes("Weak.Practice.White") && answered < 99) {
    await wait(5000);
    await drop("f3", "e5");
    answered++;
    await wait(1000);
  }
  // Six seconds each in a level of two minutes.
  expect(answered).toBeGreaterThanOrEqual(19);
  expect(answered).toBeLessThanOrEqual(21);
  expect(text()).toContain("Warmup.Intro.decide");
});

test("two positions without an answer pause the session, and its clock", async () => {
  await show({ pool: ["a", "b", "c"].map((id) => position("wake", id)) });
  await wait(5200);
  await wait(10_400);
  expect(text()).toContain("Warmup.Late");
  await wait(3100);
  await wait(10_400);
  await wait(3100);
  expect(text()).toContain("Warmup.Paused");
  await wait(600_000);
  expect(text()).toContain("Warmup.Paused");
  const resume = [...document.querySelectorAll("button")].find(
    (b) => b.textContent === "Warmup.Resume",
  )!;
  act(() => resume.click());
  // The level still has time for the third position.
  expect(text()).toContain("Weak.Practice.White");
  await drop("f3", "e5");
  await wait(1000);
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(onDone.mock.calls[0][0].scores.wake).toEqual({ right: 1, total: 3 });
});
