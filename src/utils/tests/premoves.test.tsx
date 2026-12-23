import { Chessground as native } from "@lichess-org/chessground";
import { read } from "@lichess-org/chessground/fen";
import type { Key } from "@lichess-org/chessground/types";
import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { Chessground } from "@/chessground/Chessground";
import { projectPremoves } from "@/chessground/premoves";
import { parseUci, type NormalMove } from "chessops";
import { getDefaultStore } from "jotai";
import { autoPromoteAtom } from "@/state/atoms";

vi.mock("@lichess-org/chessground", async (original) => {
  const library = await original<typeof import("@lichess-org/chessground")>();
  return { ...library, Chessground: vi.fn<typeof native>(library.Chessground) };
});
vi.mock("@/utils/sound", () => ({ playSoundEvent: vi.fn<() => void>() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test("castling previews both pieces and permits the rook to move again", () => {
  const position = "r3k3/8/8/8/8/8/8/4K2R";
  const white = projectPremoves(position, "white", [
    { from: "e1", to: "g1" },
    { from: "f1", to: "f4" },
  ]);
  expect(white.fen).toBe("r3k3/8/8/8/5R2/8/8/6K1");
  const black = projectPremoves(position, "black", [{ from: "e8", to: "a8" }]);
  expect(black.fen).toBe("2kr4/8/8/8/8/8/8/4K2R");
});

test("a promoted piece replaces the capture and can move in the preview", () => {
  const preview = projectPremoves("1r6/P7/8/8/8/8/8/8", "white", [
    { from: "a7", to: "b8", promotion: "knight" },
    { from: "b8", to: "c6" },
  ]);
  expect(preview.fen).toBe("8/8/2N5/8/8/8/8/8");
  expect([...preview.custom.keys()]).toEqual(["a7", "b8", "c6"]);
});

async function mount(fen: string, animate = false) {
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
  const host = document.createElement("div");
  const root = createRoot(host);
  const play = vi.fn<(move: NormalMove, premove: boolean) => void>();
  async function render(position: string, dests?: Map<Key, Key[]>) {
    await act(async () =>
      root.render(
        <MantineProvider>
          <Chessground
            fen={position}
            animation={{ enabled: animate }}
            onPremove={play}
            turnColor={dests ? "white" : "black"}
            premovable={{ enabled: true }}
            movable={{ free: false, color: "white", dests }}
          />
        </MantineProvider>,
      ),
    );
  }
  await render(fen);
  const api = vi.mocked(native).mock.results.at(-1)!.value as ReturnType<typeof native>;
  async function queue(from: Key, to: Key) {
    await act(async () => {
      api.selectSquare(from, true);
      api.selectSquare(to, true);
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  // Chessground keeps hidden squares in the DOM for reuse.
  const highlights = () =>
    [...host.querySelectorAll<HTMLElement>(".current-premove")].filter(
      (el) => el.style.display !== "none",
    );
  return { host, api, play, render, queue, highlights, close: () => act(() => root.unmount()) };
}

test("premoves snap immediately even across highlighted squares, while replies still animate", async () => {
  const board = await mount("7k/8/8/8/8/8/8/R3K3", true);
  try {
    for (const [from, to] of [
      ["a1", "a2"],
      ["a2", "a1"],
    ] as const) {
      await board.queue(from, to);
      expect(board.api.state.animation.current).toBeUndefined();
      expect(board.host.querySelector("piece.rook")).toHaveProperty("cgKey", to);
    }
    await board.render("6k1/8/8/8/8/8/8/R3K3", new Map([["a1", ["a2"]]]));
    expect(board.api.state.animation.enabled).toBe(true);
    expect(board.api.state.animation.current?.plan.anims.has("g8")).toBe(true);
  } finally {
    await board.close();
  }
});

test("dropped premoves land before the input event ends, so quick drags chain", async () => {
  const board = await mount("7k/8/8/8/8/8/8/R3K3", true);
  document.body.append(board.host);
  try {
    // No await between drops: chessground's delayed callback never gets to run.
    for (const [from, to] of [
      ["a1", "a4"],
      ["a4", "d4"],
      ["d4", "d7"],
    ] as const) {
      act(() => {
        board.api.state.selected = undefined;
        board.api.selectSquare(from, true);
        board.api.selectSquare(to, true);
        board.host.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      });
      expect(board.host.querySelector("piece.rook")).toHaveProperty("cgKey", to);
      expect(board.api.state.animation.current).toBeUndefined();
    }
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(read(board.api.getFen()).get("d7")?.role).toBe("rook");
    expect(board.highlights()).toHaveLength(4);
  } finally {
    await board.close();
    board.host.remove();
  }
});

test("premoves beyond five stay queued, play one per reply and clear on an illegal move", async () => {
  const fen = "7k/8/8/8/8/8/8/R3K3";
  const board = await mount(fen);
  try {
    for (const [from, to] of [
      ["a1", "a2"],
      ["a2", "a3"],
      ["a3", "a4"],
      ["a4", "a5"],
      ["a5", "a6"],
      ["a6", "a7"],
    ] as const)
      await board.queue(from, to);
    expect(read(board.api.getFen()).get("a7")?.role).toBe("rook");
    expect(board.highlights()).toHaveLength(7);
    expect(board.play).not.toHaveBeenCalled();
    await board.render("6k1/8/8/8/8/8/8/R3K3", new Map([["a1", ["a2"]]]));
    expect(board.play).toHaveBeenCalledExactlyOnceWith(parseUci("a1a2"), true);
    await board.render("6k1/8/8/8/8/8/R7/4K3");
    expect(read(board.api.getFen()).get("a7")?.role).toBe("rook");
    await board.render("7k/8/8/8/8/8/R7/4K3", new Map());
    expect(board.play).toHaveBeenCalledTimes(1);
    expect(board.highlights()).toHaveLength(0);
  } finally {
    await board.close();
  }
});

test("a long sequence plays in order even when revisiting the same squares", async () => {
  const bottom = "7k/8/8/8/8/8/8/R3K3";
  const top = "7k/8/8/8/8/8/R7/4K3";
  const board = await mount(bottom);
  try {
    const moves = Array.from({ length: 32 }, (_, i) =>
      i % 2 === 0 ? (["a1", "a2"] as const) : (["a2", "a1"] as const),
    );
    for (const [from, to] of moves) await board.queue(from, to);
    for (const [i, [from, to]] of moves.entries()) {
      const fen = from === "a1" ? bottom : top;
      await board.render(fen, new Map([[from, [to]]]));
      expect(board.play).toHaveBeenCalledTimes(i + 1);
      expect(board.play).toHaveBeenLastCalledWith(parseUci(from + to), true);
      await board.render(to === "a1" ? bottom : top);
    }
    expect(board.highlights()).toHaveLength(0);
  } finally {
    await board.close();
  }
});

test("auto queen, capture and right-click restore", async () => {
  const fen = "1r5k/P7/8/8/8/8/8/4K3";
  const board = await mount(fen);
  try {
    await board.queue("a7", "b8");
    expect(read(board.api.getFen()).get("b8")?.role).toBe("queen");
    await board.queue("b8", "b3");
    await act(async () => {
      board.host
        .querySelector("cg-board")!
        .dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 2 }));
    });
    expect(board.api.getFen()).toBe(fen);
    expect(board.play).not.toHaveBeenCalled();
  } finally {
    await board.close();
  }
});

test("manual promotion offers four choices and commits the selected knight", async () => {
  const store = getDefaultStore();
  store.set(autoPromoteAtom, false);
  const board = await mount("7k/P7/8/8/8/8/8/4K3");
  try {
    await board.queue("a7", "a8");
    expect(board.host.querySelectorAll("button")).toHaveLength(4);
    await act(async () => board.host.querySelector<HTMLElement>("button .knight")!.click());
    expect(read(board.api.getFen()).get("a8")?.role).toBe("knight");
    await board.render("6k1/P7/8/8/8/8/8/4K3", new Map([["a7", ["a8"]]]));
    expect(board.play).toHaveBeenCalledExactlyOnceWith(parseUci("a7a8n"), true);
  } finally {
    await board.close();
    store.set(autoPromoteAtom, true);
  }
});
