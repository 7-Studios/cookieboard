import { describe, expect, it } from "vitest";
import { legacyDirFor, migrateLegacyPaths, rewriteLegacyPaths } from "../legacyPaths";

class MemoryStorage {
    private data = new Map<string, string>();
    get length() {
        return this.data.size;
    }
    key(i: number) {
        return [...this.data.keys()][i] ?? null;
    }
    getItem(k: string) {
        return this.data.get(k) ?? null;
    }
    setItem(k: string, v: string) {
        this.data.set(k, v);
    }
}

const NEW = "C:\\Users\\Luka\\AppData\\Roaming\\com.sevencookies.cookieboard";
const OLD = "C:\\Users\\Luka\\AppData\\Roaming\\org.encroissant.app";

describe("legacy paths", () => {
    it("finds the old folder next to the new one", () => {
        expect(legacyDirFor(NEW)).toBe(OLD);
        expect(legacyDirFor("/home/l/.local/share/com.sevencookies.cookieboard")).toBe(
            "/home/l/.local/share/org.encroissant.app",
        );
    });

    it("rewrites JSON-encoded and raw paths, leaving the rest alone", () => {
        const s = new MemoryStorage();
        s.setItem("reference-database", JSON.stringify(`${OLD}\\db\\Lumbra's Gigabase.duckdb`));
        s.setItem("databases-dir", JSON.stringify(`${OLD}\\db`));
        s.setItem("raw", `${OLD}\\puzzles\\p.db3`);
        s.setItem(
            "recent-files",
            JSON.stringify([{ path: "C:\\Users\\Luka\\Documents\\game.pgn" }]),
        );
        s.setItem("piece-set", JSON.stringify("neo"));

        const changed = rewriteLegacyPaths(s, OLD, NEW);
        expect(changed.sort()).toEqual(["databases-dir", "raw", "reference-database"]);
        expect(JSON.parse(s.getItem("reference-database")!)).toBe(
            `${NEW}\\db\\Lumbra's Gigabase.duckdb`,
        );
        expect(JSON.parse(s.getItem("databases-dir")!)).toBe(`${NEW}\\db`);
        expect(s.getItem("raw")).toBe(`${NEW}\\puzzles\\p.db3`);
        expect(JSON.parse(s.getItem("recent-files")!)[0].path).toBe(
            "C:\\Users\\Luka\\Documents\\game.pgn",
        );
    });

    it("runs once and asks for a reload only when something changed", async () => {
        const s = new MemoryStorage();
        s.setItem("databases-dir", JSON.stringify(`${OLD}\\db`));
        expect(await migrateLegacyPaths(s, async () => NEW)).toBe(true);
        s.setItem("databases-dir", JSON.stringify(`${OLD}\\db`));
        expect(await migrateLegacyPaths(s, async () => NEW)).toBe(false);
        expect(JSON.parse(s.getItem("databases-dir")!)).toBe(`${OLD}\\db`);

        const fresh = new MemoryStorage();
        expect(await migrateLegacyPaths(fresh, async () => NEW)).toBe(false);
    });
});
