import { describe, expect, it } from "vitest";
import stockfish from "@/data/stockfish.json";
import {
    BUNDLED_ENGINE_ID,
    bundledEngineSettings,
    withBundledEngineStorage,
} from "../bundledEngine";
import { engineSchema } from "../engines";

const KEY = "engines/engines.json";
const PATH = "C:\\Apps\\CookieBoard\\stockfish.exe";

function setup(initial: unknown, path: string | null = PATH) {
    const state = {
        file: initial === null ? null : JSON.stringify(initial),
        path,
        writes: 0,
    };
    const flags = new Map<string, string>();
    const storage = withBundledEngineStorage(
        {
            getItem: async () => state.file,
            setItem: async (_, value) => {
                state.file = value;
                state.writes++;
            },
            removeItem: async () => {},
        },
        async () => state.path,
        { getItem: (k) => flags.get(k) ?? null, setItem: (k, v) => void flags.set(k, v) },
    );
    const read = async () => JSON.parse((await storage.getItem(KEY)) ?? "null");
    return { state, read };
}

const lc0 = { type: "local", id: "lc0", name: "Leela", version: "", path: "C:\\lc0.exe" };
const ownStockfish = { ...lc0, id: "sf", name: "Stockfish", version: "17", path: "C:\\sf17.exe" };

describe("bundled Stockfish", () => {
    it("is ready on a new install and saved with every field", async () => {
        const { state, read } = setup(null);
        const [engine] = await read();
        expect(engine).toMatchObject({ path: PATH, version: stockfish.version, loaded: true });
        expect(engineSchema.parse(engine)).toEqual(engine);
        expect(JSON.parse(state.file!)).toHaveLength(1);

        await read();
        expect(state.writes).toBe(1);
    });

    it("uses 512 MB and 4 threads, fewer on small computers", () => {
        const threads = (cores: number) =>
            bundledEngineSettings(cores).find((s) => s.name === "Threads")?.value;
        expect([1, 2, 4, 8, 16].map(threads)).toEqual([1, 2, 2, 4, 4]);
        expect(bundledEngineSettings(8)).toContainEqual({ name: "Hash", value: 512 });
    });

    it("joins other engines but not another Stockfish", async () => {
        expect((await setup([lc0]).read()).map((e: { id: string }) => e.id)).toEqual([
            BUNDLED_ENGINE_ID,
            "lc0",
        ]);

        const own = setup([ownStockfish, lc0]);
        expect(await own.read()).toEqual([ownStockfish, lc0]);
        expect(own.state.writes).toBe(0);
    });

    it("does not come back after being removed", async () => {
        const { state, read } = setup(null);
        await read();
        state.file = "[]";
        expect(await read()).toEqual([]);
    });

    it("follows the installed file and keeps the user's changes", async () => {
        const { state, read } = setup(null);
        const [engine] = await read();
        const settings = [{ name: "Threads", value: 8 }];
        state.file = JSON.stringify([{ ...engine, name: "Mine", version: "18", settings }]);
        state.path = "/Applications/CookieBoard.app/Contents/MacOS/stockfish";
        expect(await read()).toEqual([
            { ...engine, name: "Mine", settings, path: state.path, version: stockfish.version },
        ]);
    });

    it("leaves the list alone without a bundled file or with a broken list", async () => {
        expect(await setup(null, null).read()).toBeNull();
        const broken = setup({ not: "a list" });
        expect(await broken.read()).toEqual({ not: "a list" });
        expect(broken.state.writes).toBe(0);
    });
});
