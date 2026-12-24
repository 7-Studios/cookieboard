import type { Api } from "@lichess-org/chessground/api";
import { createRef } from "react";
import { BoardBadge } from "@/components/boards/BoardBadge";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { Chessground } from "@/chessground/Chessground";
import type { Classification } from "@/utils/classification/types";
import { classificationBoardIconUrl } from "@/utils/packs/classification";

vi.mock("@mantine/core", () => ({ Box: "div" }));
const api = vi.hoisted(() => ({
  state: { highlight: {} },
  set: vi.fn<Api["set"]>(),
  getFen: () => "",
  destroy: vi.fn<Api["destroy"]>(),
}));
vi.mock("@lichess-org/chessground", () => ({
  Chessground: (element: HTMLElement) => {
    element.appendChild(document.createElement("cg-board"));
    return api;
  },
}));
vi.mock("@/utils/sound", () => ({ playSoundEvent: vi.fn<() => void>() }));

test("stepping forward and back sends one update per position", () => {
  const root = createRoot(document.createElement("div"));
  const render = (fen: string) => flushSync(() => root.render(<Chessground fen={fen} />));
  const start = "8/8/8/8/8/8/4P3/8";
  try {
    render(start);
    for (const fen of ["8/8/8/8/4P3/8/8/8", start]) {
      api.set.mockClear();
      render(fen);
      expect(api.set).toHaveBeenCalledTimes(1);
      expect(api.set).toHaveBeenCalledWith(expect.objectContaining({ fen }));
    }
  } finally {
    root.unmount();
  }
  expect(api.destroy).toHaveBeenCalledTimes(1);
});

test("returning from Explain restores the badge and changing the grade replaces its image", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const ref = createRef<HTMLDivElement>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const render = (preview: boolean, classification: Classification = "best") =>
    flushSync(() =>
      root.render(
        <div ref={ref}>
          <Chessground key={preview ? "preview" : "position"} viewOnly={preview} />
          {!preview && (
            <BoardBadge
              classification={classification}
              square={classification === "best" ? 20 : 44}
              orientation="white"
              containerRef={ref}
            />
          )}
        </div>,
      ),
    );
  try {
    render(true);
    expect(host.querySelector(".cb-board-badge")).toBeNull();
    render(false);
    await vi.waitFor(() => expect(host.querySelector(".cb-board-badge")).not.toBeNull());
    const best = host.querySelector(".cb-board-badge");
    expect(best?.getAttribute("src")).toBe(classificationBoardIconUrl("best"));

    render(false, "mistake");
    const mistake = host.querySelector(".cb-board-badge");
    expect(mistake?.getAttribute("src")).toBe(classificationBoardIconUrl("mistake"));
    expect(best?.parentElement).toBeNull();
  } finally {
    root.unmount();
    vi.unstubAllGlobals();
  }
});
