import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Chessground } from "@/chessground/Chessground";

vi.mock("@/utils/sound", () => ({ playSoundEvent: vi.fn<() => void>() }));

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

test("a board that does not manage arrows keeps, toggles and clears the user's", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (fen: string) =>
    act(async () =>
      root.render(
        <MantineProvider>
          <Chessground
            fen={fen}
            animation={{ enabled: false }}
            drawable={{ enabled: true, visible: true, autoShapes: [] }}
          />
        </MantineProvider>,
      ),
    );
  const frame = () => act(async () => new Promise((resolve) => setTimeout(resolve, 40)));
  const arrows = () => host.querySelectorAll(".cg-custom-svgs polygon").length;
  /** Right-drags between the centers of two squares, given as [column, row] from the top left. */
  async function draw(from: [number, number], to: [number, number], fast = false) {
    const at = ([x, y]: [number, number]) => ({
      bubbles: true,
      button: 2,
      buttons: 2,
      clientX: x * 100 + 50,
      clientY: y * 100 + 50,
    });
    const board = host.querySelector("cg-board")!;
    act(() => {
      board.dispatchEvent(new MouseEvent("mousedown", at(from)));
      document.dispatchEvent(new MouseEvent("mousemove", at(to)));
    });
    if (!fast) await frame();
    act(() => {
      document.dispatchEvent(new MouseEvent("mouseup", at(to)));
    });
    await frame();
  }
  try {
    await render("7k/8/8/8/8/8/8/R3K3");
    await draw([0, 7], [0, 3]);
    await draw([4, 7], [4, 5]);
    expect(arrows()).toBe(2);
    await draw([0, 7], [0, 3]);
    expect(arrows()).toBe(1);

    await act(async () => host.querySelector<HTMLElement>("cg-board")!.click());
    await frame();
    expect(arrows()).toBe(0);

    // Released before the next frame: still an arrow, not a marked starting square.
    await draw([0, 7], [0, 3], true);
    expect(arrows()).toBe(1);
    await render("6k1/8/8/8/8/8/8/R3K3");
    await frame();
    expect(arrows()).toBe(0);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
