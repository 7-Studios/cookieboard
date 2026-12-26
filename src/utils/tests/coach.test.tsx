import { MantineProvider } from "@mantine/core";
import { createInstance } from "i18next";
import { getDefaultStore } from "jotai";
import { linePreviewAtom, tacticPreviewAtom } from "@/state/tacticPreview";
import { act } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { describe, expect, test, vi } from "vitest";
import { TreeStateContext } from "@/components/common/TreeStateContext";
import { MoveCoach } from "@/components/panels/analysis/report/MoveCoach";
import { createTreeStore } from "@/state/store/tree";
import en from "@/translation/en-US.json";
import pt from "@/translation/pt-BR.json";
import { explainMove, moveLabel } from "@/utils/reports/coach";
import { buildReport } from "@/utils/reports/format";

const i18n = createInstance();
void i18n.init({
  initAsync: false,
  showSupportNotice: false,
  resources: { en, pt },
  lng: "pt",
  keySeparator: false,
});
const t = i18n.getFixedT("pt");
const line = (cp: number, uciMoves: string[], sanMoves: string[]) => ({
  depth: 18,
  nodes: 2000,
  nps: 1000,
  multipv: 1,
  score: { value: { type: "cp" as const, value: cp }, wdl: null },
  uciMoves,
  sanMoves,
});
function reportFor(
  initialFen: string,
  uci: string,
  lines: ReturnType<typeof line>[],
  reply?: ReturnType<typeof line>,
) {
  return buildReport({
    initialFen,
    gameHash: "sample",
    moves: [uci],
    bookPlies: 0,
    analysis: [
      { best: lines, novelty: false, is_sacrifice: false },
      ...(reply ? [{ best: [reply], novelty: false, is_sacrifice: false }] : []),
    ],
    engine: { name: "Stockfish", version: null, id: "sf", path: "" },
    goMode: { t: "Time", c: 5000 },
    options: { multiPv: 2, reversed: true, annotateNovelties: false, adaptive: true },
  });
}
const rook = reportFor(
  "rnbqk3/pp1npBb1/2p2rpp/6N1/8/2N5/PPP2PPP/R1BQK2R b KQq - 1 12",
  "f6f7",
  [line(-250, ["f6f7", "g5f7", "e8f7"], ["Rxf7", "Nxf7", "Kxf7"]), line(449, ["e8f8"], ["Kf8"])],
  line(-270, ["g5f7"], ["Nxf7"]),
);

describe("report explanations", () => {
  test("explains the actual exchange and second choice from Black's perspective", () => {
    const snapshot = JSON.stringify(rook);
    const move = rook.classified[0];
    expect(moveLabel(move)).toBe("12... Rxf7");
    expect(move.classification).toBe("great");
    const result = explainMove(rook, move, t);
    expect(result).toContain("a torre por duas peças, o bispo e o cavalo");
    expect(result).toContain("Kf8");
    expect(explainMove(rook, move, i18n.getFixedT("en"))).toContain(
      "the rook for the bishop and the knight",
    );
    expect(JSON.stringify(rook)).toBe(snapshot);
  });
  test("does not infer a trade from an incomplete line", () => {
    const report = structuredClone(rook);
    report.analysis[0].best[0].uciMoves.pop();
    const text = explainMove(report, report.classified[0], t);
    expect(text).not.toContain("duas peças");
    expect(text).toContain("Kf8");
  });
  test("identifies the queen exposed by Kxb2 from the engine reply", () => {
    const report = reportFor(
      "r3k3/pp2p3/2p1N1pp/q7/8/5Q2/PbPn1PPP/1K1R3R w - - 3 26",
      "b1b2",
      [line(662, ["d1d2"], ["Rxd2"])],
      line(-903, ["d2f3"], ["Nxf3"]),
    );
    const text = explainMove(report, report.classified[0], t);
    expect(text).toContain("Nxf3 captura a dama em f3");
    expect(text).toContain("Rxd2");
  });
  test("handles mate without an engine search after the final move", () => {
    const report = reportFor("7k/8/6K1/8/8/8/8/R7 w - - 0 12", "a1a8", [
      line(800, ["a1a8"], ["Ra8#"]),
    ]);
    expect(explainMove(report, report.classified[0], t)).toBe(pt.translation["Coach.Checkmate"]);
  });
  test("explains a near tie without upgrading Excellent", () => {
    const report = reportFor(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      "d2d4",
      [line(24, ["e2e4"], ["e4"])],
      line(22, ["d7d5"], ["d5"]),
    );
    expect(explainMove(report, report.classified[0], t)).toContain("décimo de peão");
    expect(report.classified[0].classification).toBe("excellent");
  });
  test("shows the follow-up to a double attack even when the knight can be taken", () => {
    const report = reportFor(
      "r1bqk2r/pp1p1pbp/2n1p1p1/4P1Nn/2Bp1B2/5Q2/PPP2PPP/RN2K2R w KQkq - 1 9",
      "f4d2",
      [line(-126, ["g5f7", "e8f7", "f4g5"], ["Nxf7", "Kxf7", "Bg5+"])],
      line(-696, ["c6e5"], ["Nxe5"]),
    );
    const text = explainMove(report, report.classified[0], t);
    expect(text).toContain("a dama em d8");
    expect(text).toContain("a torre em h8");
    expect(text).toContain("Kxf7");
    expect(text).toContain("Bg5+");
  });
  test("identifies named openings and has a fallback when no name is known", () => {
    const report = reportFor(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      "e2e4",
      [line(25, ["e2e4"], ["e4"])],
      line(25, ["c7c5"], ["c5"]),
    );
    const move = { ...report.classified[0], classification: "book" as const };
    expect(explainMove(report, move, t, "King's Pawn Game")).toContain("King's Pawn Game");
    expect(explainMove(report, move, t)).toBe(pt.translation["Coach.Book"]);
  });
  test("renders the selected move and keeps the alternative in the engine lines", () => {
    const store = createTreeStore();
    store.getState().setFen(rook.initialFen);
    store.getState().makeMove({ payload: "Rxf7" });
    const container = document.createElement("div");
    const root = createRoot(container);
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: vi.fn<MediaQueryList["addEventListener"]>(),
      removeEventListener: vi.fn<MediaQueryList["removeEventListener"]>(),
    }));
    try {
      flushSync(() =>
        root.render(
          <MantineProvider>
            <I18nextProvider i18n={i18n}>
              <TreeStateContext.Provider value={store}>
                <MoveCoach report={rook} />
              </TreeStateContext.Provider>
            </I18nextProvider>
          </MantineProvider>,
        ),
      );
      expect(container.textContent).toContain("12... Rxf7");
      expect(container.querySelector('[role="group"]')?.textContent).toContain("Kf8");
      flushSync(() => store.getState().goToStart());
      expect(container.textContent).toContain("Revisar lances");
      flushSync(() => store.getState().makeMove({ payload: "Kf8" }));
      expect(container.textContent).toContain("Voltar à partida");
      expect(container.textContent).not.toContain("trocam a torre");
      flushSync(() => container.querySelector("button")?.click());
      expect(container.textContent).toContain("12... Rxf7");
      const pin = reportFor(
        "4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1",
        "f1e2",
        [line(280, ["f1b5"], ["Bb5"])],
        line(-80, ["c6d4"], ["Nd4"]),
      );
      flushSync(() => {
        store.getState().setFen(pin.initialFen);
        store.getState().makeMove({ payload: "Be2" });
        store.getState().setActiveReport(pin);
        root.render(
          <MantineProvider>
            <I18nextProvider i18n={i18n}>
              <TreeStateContext.Provider value={store}>
                <MoveCoach report={pin} />
              </TreeStateContext.Provider>
            </I18nextProvider>
          </MantineProvider>,
        );
      });
      const original = store.getState().root;
      const toggle = container.querySelector<HTMLButtonElement>("button[aria-pressed]")!;
      expect(toggle.textContent).toBe("Explicar");
      expect(i18n.getFixedT("en")("Coach.Explain")).toBe("Explain");
      flushSync(() => toggle.click());
      expect(getDefaultStore().get(tacticPreviewAtom)?.move).toBe(
        store.getState().report.active?.classified[0],
      );
      expect(container.textContent).toContain("cravada absoluta");
      expect(toggle.getAttribute("aria-pressed")).toBe("true");
      expect(container.textContent).toContain("1. Bb5");
      expect(container.textContent).not.toContain("1. Be2");
      flushSync(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      });
      expect(getDefaultStore().get(tacticPreviewAtom)).toBeNull();
      // A line card is one hover block: gaps between moves keep the preview.
      document.body.append(container);
      const move = container.querySelector<HTMLElement>("[data-hoverable]")!;
      const pointer = (type: string, target: Element, relatedTarget: Element) =>
        act(() => {
          target.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget }));
        });
      pointer("mouseover", move, document.body);
      expect(store.getState().report.active?.classified[0]).toBeDefined();
      const shown = getDefaultStore().get(linePreviewAtom);
      expect(shown?.move).toBe(store.getState().report.active?.classified[0]);
      pointer("mouseout", move, move.parentElement!);
      expect(getDefaultStore().get(linePreviewAtom)).toBe(shown);
      expect(move.hasAttribute("data-hovered")).toBe(true);
      pointer("mouseout", move, document.body);
      expect(getDefaultStore().get(linePreviewAtom)).toBeNull();
      expect(move.hasAttribute("data-hovered")).toBe(false);
      flushSync(() => toggle.click());
      flushSync(() => store.getState().goToStart());
      expect(getDefaultStore().get(tacticPreviewAtom)).toBeNull();
      expect(store.getState().root).toBe(original);
    } finally {
      root.unmount();
      container.remove();
      vi.unstubAllGlobals();
    }
  });
});
