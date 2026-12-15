import { beforeEach, expect, test, vi } from "vitest";
import { createTreeStore } from "@/state/store/tree";
import { lichessResult, parseLichessGameId, readLichessLine, snapshotFromPgn } from "@/utils/live";
import { defaultTree } from "@/utils/treeReducer";

vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn<() => void>() }));
vi.mock("@/utils/sound", () => ({ playMoveSound: vi.fn<() => void>() }));

const store = createTreeStore();

beforeEach(() => {
    store.setState(defaultTree());
});

const mainline = () => {
    const sans: string[] = [];
    let node = store.getState().root;
    while (node.children.length > 0) {
        node = node.children[0];
        sans.push(node.san!);
    }
    return sans;
};

test("live moves extend the main line and the board follows from the end", () => {
    store.getState().syncLiveMoves(["e2e4", "e7e5"], [180000, 179000]);
    expect(mainline()).toEqual(["e4", "e5"]);
    expect(store.getState().position).toEqual([0, 0]);
    expect(store.getState().root.children[0].clock).toBe(180);

    // The same moves again (a reconnect) change nothing.
    store.getState().syncLiveMoves(["e2e4", "e7e5"]);
    expect(mainline()).toEqual(["e4", "e5"]);

    store.getState().syncLiveMoves(["e4", "e5", "Nf3"]);
    expect(mainline()).toEqual(["e4", "e5", "Nf3"]);
    expect(store.getState().position).toEqual([0, 0, 0]);
});

test("the board stays put when the viewer is looking at an earlier move", () => {
    store.getState().syncLiveMoves(["e4", "e5"]);
    store.getState().goToMove([0]);
    store.getState().syncLiveMoves(["e4", "e5", "Nf3"]);
    expect(mainline()).toEqual(["e4", "e5", "Nf3"]);
    expect(store.getState().position).toEqual([0]);
});

test("a move the viewer explored becomes a variation when the game goes elsewhere", () => {
    store.getState().syncLiveMoves(["e4", "e5"]);
    store.getState().makeMove({ payload: "Bc4" });
    expect(mainline()).toEqual(["e4", "e5", "Bc4"]);
    store.getState().syncLiveMoves(["e4", "e5", "Nf3"]);
    expect(mainline()).toEqual(["e4", "e5", "Nf3"]);
    const e5 = store.getState().root.children[0].children[0];
    expect(e5.children.map((n) => n.san)).toEqual(["Nf3", "Bc4"]);
});

test("Lichess game links and ids", () => {
    expect(parseLichessGameId("https://lichess.org/EyF0k2Qk")).toBe("EyF0k2Qk");
    expect(parseLichessGameId("lichess.org/EyF0k2Qk/black")).toBe("EyF0k2Qk");
    expect(parseLichessGameId("https://lichess.org/EyF0k2QkAbCd")).toBe("EyF0k2Qk");
    expect(parseLichessGameId("EyF0k2Qk")).toBe("EyF0k2Qk");
    expect(parseLichessGameId("DrNykterstein")).toBeNull();
});

test("Lichess stream lines", () => {
    const snapshot = { moves: [] as string[], clocks: [] as (number | undefined)[] };
    readLichessLine(
        {
            players: {
                white: { user: { name: "a" }, rating: 2000 },
                black: { user: { name: "b" } },
            },
        },
        snapshot,
    );
    readLichessLine(
        { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", wc: 180, bc: 180 },
        snapshot,
    );
    readLichessLine(
        {
            fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
            lm: "e2e4",
            wc: 178,
            bc: 180,
        },
        snapshot,
    );
    expect(snapshot).toMatchObject({
        moves: ["e2e4"],
        clocks: [178000],
        white: { name: "a", rating: 2000 },
    });
    expect(lichessResult("started")).toBeUndefined();
    expect(lichessResult("resign", "black")).toBe("0-1");
    expect(lichessResult("draw")).toBe("1/2-1/2");
});

test("chess.com daily PGN", () => {
    const snapshot = snapshotFromPgn(
        '[White "Craig"]\n[Black "erik"]\n[Result "*"]\n[WhiteElo "1491"]\n\n1. e4 {[%clk 64:45:27]} 1... d6 {[%clk 68:15:59]} *\n',
    );
    expect(snapshot.moves).toEqual(["e4", "d6"]);
    expect(snapshot.clocks[0]).toBe((64 * 3600 + 45 * 60 + 27) * 1000);
    expect(snapshot.white).toEqual({ name: "Craig", rating: 1491 });
    expect(snapshot.result).toBeUndefined();
});
