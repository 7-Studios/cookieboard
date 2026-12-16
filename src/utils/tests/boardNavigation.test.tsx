import type { Api } from "@lichess-org/chessground/api";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { Chessground } from "@/chessground/Chessground";

vi.mock("@mantine/core", () => ({ Box: "div" }));
const api = vi.hoisted(() => ({ set: vi.fn<Api["set"]>(), destroy: vi.fn<Api["destroy"]>() }));
vi.mock("@lichess-org/chessground", () => ({ Chessground: () => api }));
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
