// @vitest-environment jsdom
import { act, createRef, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("@/utils/packs/classificationAnimations", () => ({
  ANIMATION_FRAME: { width: 512, height: 384, squareX: 76, squareY: 76, square: 256 },
  classificationAnimationUrl: () => "brilliant.webm",
}));
vi.mock("@/utils/sound", () => ({ playSoundEvent: vi.fn() }));
vi.mock("@/components/boards/BoardBadge", () => ({
  useBoardBox: () => ({ x: 0.25, y: 0.4, size: 800 }),
}));

import { BadgeAnimation } from "@/components/boards/BadgeAnimation";

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout"] });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Plays the clip on a square up to the moment the static badge takes over. */
function playPastSwitch(square: number, orientation: "white" | "black") {
  const boardRef = createRef<HTMLDivElement>();
  const onPlayingChange = vi.fn();
  act(() =>
    root.render(
      <StrictMode>
        <div ref={boardRef}>
          <BadgeAnimation
            classification="brilliant"
            square={square}
            orientation={orientation}
            nodeKey="1"
            onPlayingChange={onPlayingChange}
            boardRef={boardRef}
          />
        </div>
      </StrictMode>,
    ),
  );
  const video = host.querySelector("video")!;
  expect(video).not.toBeNull();
  expect(onPlayingChange).toHaveBeenLastCalledWith(true);
  Object.defineProperty(video, "currentTime", { value: 1.1 });
  act(() => void vi.advanceTimersByTime(50));
  // The static badge is back in every case.
  expect(onPlayingChange).toHaveBeenLastCalledWith(false);
  return host.querySelector("video");
}

test.each([
  ["d8 for White", 59, "white"],
  ["h4 for White", 31, "white"],
  ["d1 for Black", 3, "black"],
  ["a4 for Black", 24, "black"],
] as const)("%s: the clip ends when the badge moves inside the square", (_, square, side) => {
  expect(playPastSwitch(square, side)).toBeNull();
});

test("elsewhere the clip goes on, with a hole over its own badge", () => {
  const video = playPastSwitch(35, "white");
  expect(video).not.toBeNull();
});

// A fractional board origin used to round the scaled video down a row of pixels.
test.each([
  ["great", "white", 300.25, 300.4],
  ["brilliant", "black", 400.25, 400.4],
] as const)("%s anchors its native frame to d5 for %s", (classification, orientation, x, y) => {
  const boardRef = createRef<HTMLDivElement>();
  act(() => {
    root.render(
      <div ref={boardRef}>
        <BadgeAnimation
          classification={classification}
          square={35}
          orientation={orientation}
          nodeKey="d5"
          onPlayingChange={vi.fn()}
          boardRef={boardRef}
        />
      </div>,
    );
  });
  const { style } = host.querySelector("video")!;
  expect(style.left).toBe(`${x}px`);
  expect(style.top).toBe(`${y}px`);
  expect(style.width).toBe("512px");
  expect(style.height).toBe("384px");
  expect(style.transform).toBe("scale(0.390625) translate(-76px, -76px)");
});
