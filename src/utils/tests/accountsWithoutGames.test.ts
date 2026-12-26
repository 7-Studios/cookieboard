import { expect, test, vi } from "vitest";
import type { DatabaseInfo } from "@/bindings";
import type { Session } from "@/utils/session";

vi.mock("@tauri-apps/plugin-log", () => ({ info: vi.fn(), warn: vi.fn() }));
vi.mock("@/utils/accounts/useAccountSync", () => ({ useAccountSync: () => vi.fn() }));
vi.mock("@/utils/db", () => ({ getDatabases: vi.fn() }));

import { accountsWithoutGames } from "@/utils/accounts/useStartupSync";

const sessions = [
    { chessCom: { username: "Cookie", stats: {} }, updatedAt: 0 },
    { chessCom: { username: "Friend", stats: {} }, updatedAt: 0 },
] as Session[];
const db = (filename: string, type = "success") => ({ type, filename }) as DatabaseInfo;

test("a linked account without a database is offered its first download", () => {
    const missing = accountsWithoutGames(sessions, [db("cookie_chesscom.duckdb")]);
    expect(missing.map((a) => a.title)).toEqual(["Friend"]);
});

test("a database still being created, which can't be read yet, does not count", () => {
    const missing = accountsWithoutGames(sessions, [
        db("Cookie_chesscom.duckdb"),
        db("C:/db/Friend_chesscom.duckdb", "error"),
    ]);
    expect(missing.map((a) => a.title)).toEqual(["Friend"]);
});

test("nothing is offered once every account has games", () => {
    expect(
        accountsWithoutGames(sessions, [
            db("Cookie_chesscom.duckdb"),
            db("Friend_chesscom.duckdb"),
        ]),
    ).toEqual([]);
});
