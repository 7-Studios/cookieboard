import { MantineProvider } from "@mantine/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { GameCurve } from "@/components/home/GameCurve";

vi.mock("@mantine/hooks", async (original) => ({
  ...(await original<typeof import("@mantine/hooks")>()),
  useElementSize: () => ({ ref: () => {}, width: 400, height: 80 }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { move: string }) => (values ? `${key} ${values.move}` : key),
  }),
}));

test("each error on the chart opens the game at its own move", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  const onOpenAt = vi.fn();
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root.render(
      <MantineProvider env="test">
        <GameCurve
          side="white"
          onOpenAt={onOpenAt}
          curve={{
            white: [50, 40, 60, 20, 25, 5],
            errors: [
              { ply: 1, color: "white", kind: "mistake", label: "1. f3" },
              { ply: 2, color: "black", kind: "miss", label: "1... a6" },
              { ply: 5, color: "white", kind: "blunder", label: "3. g4" },
            ],
          }}
        />
      </MantineProvider>,
    ),
  );
  const buttons = [...document.querySelectorAll("button")];
  expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
    "Review.IsMistake 1. f3",
    "Review.IsBlunder 3. g4",
  ]);
  act(() => buttons[1].click());
  expect(onOpenAt.mock.calls).toEqual([[5]]);
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
