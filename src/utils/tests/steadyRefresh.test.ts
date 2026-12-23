// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { keepRefreshRate, REFRESH_HOLD_MS } from "../steadyRefresh";

const animation = { play: vi.fn(), pause: vi.fn(), cancel: vi.fn() };

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    // jsdom has no Web Animations.
    HTMLElement.prototype.animate = vi.fn(() => animation as unknown as Animation);
});
afterEach(() => vi.useRealTimers());

const move = () => window.dispatchEvent(new Event("pointermove"));
const dot = () => document.querySelector("[data-cb-refresh]");

test("new frames are drawn only while the pointer moves", () => {
    const stop = keepRefreshRate();
    expect(animation.play).not.toHaveBeenCalled();
    animation.pause.mockClear();

    move();
    vi.advanceTimersByTime(REFRESH_HOLD_MS - 1);
    move();
    vi.advanceTimersByTime(REFRESH_HOLD_MS - 1);
    expect(animation.play).toHaveBeenCalledTimes(1);
    expect(animation.pause).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(animation.pause).toHaveBeenCalledTimes(1);
    move();
    expect(animation.play).toHaveBeenCalledTimes(2);
    stop();
});

test("cleanup removes the dot and stops listening", () => {
    const stop = keepRefreshRate();
    expect(dot()).not.toBeNull();
    stop();
    expect(dot()).toBeNull();
    move();
    expect(animation.play).not.toHaveBeenCalled();
    expect(animation.cancel).toHaveBeenCalled();
});
