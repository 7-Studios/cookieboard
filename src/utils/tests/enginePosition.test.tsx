import { MantineProvider } from "@mantine/core";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { Provider, createStore, useAtomValue } from "jotai";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import type { BestMoves, EngineOptions } from "@/bindings";
import AnalysisPositionEditor from "@/components/boards/AnalysisPositionEditor";
import EvalListener from "@/components/boards/EvalListener";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import {
  activeTabAtom,
  bestMovesFamily,
  currentBoardEditingAtom,
  currentThreatAtom,
  engineMovesFamily,
  enginesAtom,
  tabsAtom,
} from "@/state/atoms";
import { createTreeStore } from "@/state/store/tree";
import { defaultTree } from "@/utils/treeReducer";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/utils/sound", () => ({
  playMoveSound: vi.fn<() => void>(),
  playSoundEvent: vi.fn<() => void>(),
}));

afterEach(() => {
  clearMocks();
  vi.unstubAllGlobals();
});

test("the board uses the engine line for the chosen turn when both turns are cached", async () => {
  const saved = Promise.withResolvers<void>();
  mockIPC((cmd) => {
    if (cmd === "plugin:fs|write_text_file") saved.resolve();
    return cmd.startsWith("plugin:path|") ? "/engines/config.json" : true;
  });
  const store = createStore();
  const tab = "edited-position";
  const engine = "stockfish";
  const pieces = "K2R4/1P1Q4/P5q1/7P/7p/1p6/p7/1k4r1";
  const whiteFen = `${pieces} w - - 0 1`;
  const blackFen = `${pieces} b - - 0 1`;
  const line = (uci: string): BestMoves => ({
    depth: 20,
    multipv: 1,
    nodes: 1,
    nps: 1,
    sanMoves: [],
    uciMoves: [uci],
    score: { value: { type: "cp", value: 30 }, wdl: null },
  });
  store.set(activeTabAtom, tab);
  store.set(enginesAtom, [
    {
      id: engine,
      type: "local",
      name: "Stockfish",
      path: "stockfish",
      version: "19",
      loaded: true,
    },
  ]);
  await saved.promise;
  store.set(
    engineMovesFamily({ tab, engine }),
    new Map([
      [`${whiteFen}:`, [line("h5g6")]],
      [`${blackFen}:`, [line("g6a6")]],
    ]),
  );

  expect(store.get(bestMovesFamily({ fen: whiteFen, gameMoves: [] })).get(0)?.[0].pv).toEqual([
    "h5g6",
  ]);
  expect(store.get(bestMovesFamily({ fen: blackFen, gameMoves: [] })).get(0)?.[0].pv).toEqual([
    "g6a6",
  ]);
});

function EditingWorkspace() {
  return useAtomValue(currentBoardEditingAtom) ? <AnalysisPositionEditor /> : <EvalListener />;
}

test("Play & analyze sends the edited position with Black to move and includes the next played move", async () => {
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
  const engine = {
    id: "stockfish",
    type: "local",
    path: "stockfish",
    name: "Stockfish",
    version: "19",
    loaded: true,
  };
  const searches: EngineOptions[] = [];
  mockIPC(
    (cmd, payload) => {
      if (cmd.startsWith("plugin:path|")) return "/engines/engines.json";
      if (cmd === "plugin:fs|read_text_file")
        return new TextEncoder().encode(JSON.stringify([engine]));
      if (cmd === "get_best_moves") {
        searches.push((payload as { options: EngineOptions }).options);
        return null;
      }
      return true;
    },
    { shouldMockEvents: true },
  );
  const tab = "analysis";
  const store = createStore();
  store.set(tabsAtom, [{ value: tab, name: tab, type: "analysis", gameOrigin: { kind: "none" } }]);
  store.set(activeTabAtom, tab);
  store.set(currentBoardEditingAtom, true);
  store.set(currentThreatAtom, true);

  const tree = createTreeStore(undefined, defaultTree("r3k3/8/8/8/8/8/8/4K3 w - - 0 1"));
  const host = document.createElement("div");
  host.innerHTML = '<div id="left"></div><div id="topRight"></div><div id="bottomRight"></div>';
  document.body.append(host);
  const root = createRoot(host.appendChild(document.createElement("div")));
  try {
    await act(async () => {
      root.render(
        <Provider store={store}>
          <MantineProvider>
            <TreeStateContext.Provider value={tree}>
              <EditingWorkspace />
            </TreeStateContext.Provider>
          </MantineProvider>
        </Provider>,
      );
    });
    const blackPawn = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Fen.Black · Coach.Pawn"]',
    )!;
    await act(async () => blackPawn.click());
    const board = host.querySelector("cg-board")!;
    vi.spyOn(board, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 800));
    await act(async () => {
      board.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 150, clientY: 150 }));
    });
    await act(async () => host.querySelector<HTMLInputElement>('input[value="black"]')!.click());
    const apply = [...host.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Editor.Analyze"),
    )!;
    expect(apply.disabled).toBe(false);
    await act(async () => apply.click());

    const editedFen = "r3k3/1p6/8/8/8/8/8/4K3 b - - 0 1";
    expect(tree.getState().currentNode().fen).toBe(editedFen);
    expect(store.get(currentThreatAtom)).toBe(false);
    await act(async () =>
      vi.waitFor(() => expect(searches.at(-1)).toMatchObject({ fen: editedFen, moves: [] })),
    );

    await act(async () => tree.getState().makeMove({ payload: "b5" }));
    expect(tree.getState().currentNode().fen).toBe("r3k3/8/8/1p6/8/8/8/4K3 w - - 0 2");
    await act(async () =>
      vi.waitFor(() => expect(searches.at(-1)).toMatchObject({ fen: editedFen, moves: ["b7b5"] })),
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
