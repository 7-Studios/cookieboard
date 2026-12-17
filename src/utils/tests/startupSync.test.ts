import { expect, test, vi } from "vitest";
import { startupAccounts } from "@/utils/accounts/useStartupSync";

vi.mock("@tauri-apps/plugin-log", () => ({ info: vi.fn(), warn: vi.fn() }));
vi.mock("@/utils/accounts/useAccountSync", () => ({ useAccountSync: () => vi.fn() }));
vi.mock("@/utils/db", () => ({ getDatabases: vi.fn() }));

test("lists every linked account with what the sync needs", () => {
    const sessions = [
        { chessCom: { username: "Cookie" }, updatedAt: 0 },
        {
            lichess: {
                username: "cookie",
                accessToken: "t",
                account: {
                    username: "Cookie",
                    perfs: { blitz: { games: 10 }, rapid: { games: 5 } },
                },
            },
            updatedAt: 0,
        },
        { player: "nobody", updatedAt: 0 },
    ];
    // oxlint-disable-next-line typescript/no-explicit-any
    expect(startupAccounts(sessions as any)).toEqual([
        { type: "chesscom", title: "Cookie" },
        { type: "lichess", title: "Cookie", token: "t", total: 15 },
    ]);
});
