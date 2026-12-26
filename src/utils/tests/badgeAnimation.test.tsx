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
  useBoardBox: () => ({ x: 0, y: 0, size: 800 }),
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
