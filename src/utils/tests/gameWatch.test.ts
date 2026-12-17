import { expect, test, vi } from "vitest";
import { isNewGame, nextDelay, WATCH_INTERVAL_MS } from "@/utils/accounts/useGameWatch";

vi.mock("@tauri-apps/plugin-log", () => ({ info: vi.fn(), warn: vi.fn() }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));
vi.mock("@/utils/accounts/useAccountSync", () => ({ useAccountSync: () => vi.fn() }));
vi.mock("@/utils/db", () => ({ getDatabases: vi.fn() }));

test("checks every minute and backs off after failures or rate limits", () => {
    expect(nextDelay(0)).toBe(WATCH_INTERVAL_MS);
    expect(nextDelay(2)).toBe(4 * WATCH_INTERVAL_MS);
    expect(nextDelay(6)).toBe(15 * 60_000);
    expect(nextDelay(0, true)).toBe(5 * 60_000);
});

test("only a game finished after the one seen before is new", () => {
    const game = { id: "a", at: 1000 };
    // The first check only records the newest game.
    expect(isNewGame(undefined, game)).toBe(false);
    expect(isNewGame(null, game)).toBe(true);
    expect(isNewGame(game, game)).toBe(false);
    expect(isNewGame(game, { id: "b", at: 2000 })).toBe(true);
    expect(isNewGame(game, { id: "c", at: 500 })).toBe(false);
    expect(isNewGame(game, null)).toBe(false);
});
