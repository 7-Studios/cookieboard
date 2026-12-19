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
