import { parseUci, type Move } from "chessops";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createTreeStore } from "@/state/store/tree";
import { playMoveSound, playSoundEvent } from "@/utils/sound";

const urls: string[] = [];

beforeEach(() => {
    urls.length = 0;
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function (
        this: HTMLMediaElement,
    ) {
        urls.push(this.src);
    });
});

afterEach(() => vi.restoreAllMocks());

/** Names of the files played, in any order (each one loads on its own). */
async function played(count: number) {
    // Give a sound that should not play the time to show up.
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(urls).toHaveLength(count);
    return urls.map((url) => url.replace(/^.*\/|\.\w+(\?.*)?$/g, "")).sort();
}

const uci = (move: string) => parseUci(move) as Move;

test("setting a premove plays the pack's own premove sound", async () => {
    playSoundEvent("premove", { exact: true, force: true });
    expect(await played(1)).toEqual(["premove"]);
});

test("a mating premove plays only the game-end cue, over the opponent's move", async () => {
    playMoveSound("Kg8", { opponent: true, live: true });
    playMoveSound("Rxa8#", { gameOver: true, live: true });
    expect(await played(2)).toEqual(["game-end", "move-self"]);
});

test("a capture with check plays only the check sound", async () => {
    playMoveSound("Rxa8+", { live: true });
    expect(await played(1)).toEqual(["move-check"]);
});

test("a premove right after a capture with check: both moves are heard", async () => {
    // Black plays Qxe2+ and the queued Bxe2 answers at once.
    const store = createTreeStore();
    const { setFen, appendMove, makeMove } = store.getState();
    setFen("4k3/8/8/4q3/8/8/P3P3/4KB2 b - - 0 1");
    appendMove({ payload: uci("e5e2"), opponent: true });
    makeMove({ payload: uci("f1e2") });
    expect(await played(2)).toEqual(["capture", "move-check"]);
});

test("rebuilding a game does not play a burst of sounds", async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
    const store = createTreeStore();
    for (const move of ["e2e4", "e7e5", "g1f3", "b8c6"])
        store.getState().appendMove({ payload: uci(move) });
    expect(await played(1)).toEqual(["move-self"]);
});
