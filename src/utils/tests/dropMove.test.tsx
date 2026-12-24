import { MantineProvider } from "@mantine/core";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Chessground } from "@/chessground/Chessground";

vi.mock("@/utils/sound", () => ({ playSoundEvent: vi.fn<() => void>() }));

const BEFORE = "7k/8/8/8/8/8/8/R6K";
const AFTER = "7k/8/8/8/R7/8/8/7K";

beforeEach(() => {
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
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 800, 800),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A board whose owner re-renders on its own (a clock tick, engine lines) and may refuse moves. */
async function mount(accept: boolean) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const after = vi.fn<(orig: string, dest: string) => void>();
  let tick = () => {};
  function Owner() {
    const [fen, setFen] = useState(BEFORE);
    const [clock, setClock] = useState(0);
    tick = () => setClock((n) => n + 1);
    return (
      <Chessground
        key="board"
        fen={fen}
        lastMove={undefined}
        highlight={{ custom: new Map([["h8", `tick-${clock}`]]) }}
        trustAllEvents
        // jsdom times frames differently: a refused move would glide to a wrong place.
        animation={{ enabled: accept }}
        turnColor={fen === BEFORE ? "white" : "black"}
        drawable={{ enabled: true, visible: true, autoShapes: [] }}
        movable={{
          free: false,
          color: "white",
          dests: new Map([["a1", ["a4", "a5"]]]),
          events: {
            after: (orig, dest) => {
              after(orig, dest);
              if (accept) setFen(AFTER);
            },
          },
        }}
      />
    );
  }
  await act(async () =>
    root.render(
      <MantineProvider>
        <Owner />
      </MantineProvider>,
    ),
  );
  const at = (x: number, y: number, buttons: number) => ({
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons,
    clientX: x * 100 + 50,
    clientY: y * 100 + 50,
  });
  const frame = () => act(async () => new Promise((resolve) => setTimeout(resolve, 40)));
  return {
    after,
    frame,
    tick: () => act(() => tick()),
    /** Column and row of the rook on screen. */
    rook: () => host.querySelector<HTMLElement>("piece.rook")!.style.transform,
    rookMoving: () => host.querySelector("piece.rook")!.classList.contains("anim"),
    async drag(to: [number, number]) {
      act(() => {
        host.querySelector("cg-board")!.dispatchEvent(new MouseEvent("mousedown", at(0, 7, 1)));
        document.dispatchEvent(new MouseEvent("mousemove", at(...to, 1)));
      });
      await frame();
      act(() => {
        document.dispatchEvent(new MouseEvent("mouseup", at(...to, 0)));
      });
    },
    async unmount() {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

test("a render between the drop and the move does not send the piece back", async () => {
  const board = await mount(true);
  try {
    await board.drag([0, 4]);
    board.tick();
    expect(board.rook()).toBe("translate(0px,400px)");
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    expect(board.after).toHaveBeenCalledExactlyOnceWith("a1", "a4");
    expect(board.rookMoving()).toBe(false);
    await board.frame();
    expect(board.rook()).toBe("translate(0px,400px)");
  } finally {
    await board.unmount();
  }
});

test("a move the owner refuses goes back, and the board keeps updating", async () => {
  const board = await mount(false);
  try {
    await board.drag([0, 4]);
    board.tick();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(board.rook()).toBe("translate(0px,700px)");
    // The next one is not stuck behind the refused move.
    await board.drag([0, 3]);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    board.tick();
    expect(board.after).toHaveBeenCalledTimes(2);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(board.rook()).toBe("translate(0px,700px)");
  } finally {
    await board.unmount();
  }
});
