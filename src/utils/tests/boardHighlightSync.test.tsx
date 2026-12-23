import type { Key } from "@lichess-org/chessground/types";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { Chessground } from "@/chessground/Chessground";
import { CLASSIFICATIONS } from "@/utils/classification/types";

vi.mock("@mantine/core", () => ({ Box: "div" }));
vi.mock("@/utils/sound", () => ({ playSoundEvent: vi.fn<() => void>() }));

test("both last-move squares switch classification in the same frame as the badge", () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  const squares: Key[] = ["d5", "d2"];
  try {
    for (const classification of ["best", "inaccuracy", ...CLASSIFICATIONS]) {
      flushSync(() =>
        root.render(
          <Chessground
            fen="4k3/8/8/8/8/8/3q4/4K3"
            lastMove={squares}
            highlight={{
              custom: new Map(squares.map((square) => [square, `cb-cls-${classification}`])),
            }}
          />,
        ),
      );
      const highlights = [...host.querySelectorAll<HTMLElement>("square.last-move")].filter(
        (square) => square.style.display !== "none",
      );
      expect(highlights.map((square) => square.className)).toEqual([
        `last-move cb-cls-${classification}`,
        `last-move cb-cls-${classification}`,
      ]);
    }
  } finally {
    root.unmount();
    vi.unstubAllGlobals();
  }
});

test.each([1, 1.25, 1.5, 2])("outcomes share the board's rounded dimensions at DPR %s", (ratio) => {
  vi.stubGlobal("devicePixelRatio", ratio);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const bounds = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue(new DOMRect(0, 0, 845, 845));
  const host = document.createElement("div");
  host.dataset.boardFrame = "";
  const root = createRoot(host);
  try {
    flushSync(() => root.render(<Chessground fen="start" />));
    const board = host.querySelector<HTMLElement>("cg-container")!;
    expect(parseFloat(board.style.width)).toBeLessThan(845);
    expect(host.style.getPropertyValue("---cg-width")).toBe(board.style.width);
    expect(host.style.getPropertyValue("---cg-height")).toBe(board.style.height);
  } finally {
    root.unmount();
    bounds.mockRestore();
    vi.unstubAllGlobals();
  }
});
