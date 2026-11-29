import { describe, expect, test } from "vitest";
import {
    buildPieceCss,
    defaultPieceSet,
    groupBundledPieces,
    parsePiecePack,
    PIECE_CODES,
} from "@/utils/packs/pieces";
import {
    coveredEvents,
    defaultSoundCollection,
    fallbackChain,
    groupBundledSounds,
    isCompleteSoundPack,
    moveSoundEvents,
    resolveSoundFile,
} from "@/utils/packs/sounds";

const allPieces = PIECE_CODES.map((c) => `${c}.svg`);

describe("piece pack parser", () => {
    test("accepts the 12 standard names, case-insensitive", () => {
        const parsed = parsePiecePack(allPieces.map((f) => f.toLowerCase()));
        expect(parsed.complete).toBe(true);
        expect(parsed.files.wK).toBe("wk.svg");
        expect(parsed.files.bN).toBe("bn.svg");
    });

    test("reports missing pieces and ignores other files", () => {
        const parsed = parsePiecePack(["wK.svg", "README.md", "bQ.png", "wX.svg", "wK.jpg"]);
        expect(parsed.complete).toBe(false);
        expect(Object.keys(parsed.files).sort()).toEqual(["bQ", "wK"]);
        expect(parsed.missing).toHaveLength(10);
    });

    test("prefers SVG over PNG", () => {
        expect(parsePiecePack(["wK.png", "wK.svg"]).files.wK).toBe("wK.svg");
        expect(parsePiecePack(["wK.svg", "wK.png"]).files.wK).toBe("wK.svg");
    });

    test("builds chessground CSS", () => {
        const css = buildPieceCss({ wP: "/a/wP.svg", bK: 'x"y.png' });
        expect(css).toContain('.pawn.white {background-image:url("/a/wP.svg")}');
        expect(css).toContain('.king.black {background-image:url("x\\"y.png")}');
    });

    test("groups bundled files and picks neo as default only when complete", () => {
        const modules = Object.fromEntries(
            allPieces.map((f) => [`/assets/packs/pieces/neo/${f}`, `/assets/${f}`]),
        );
        const packs = groupBundledPieces({
            ...modules,
            "/assets/packs/pieces/half/wK.svg": "/x.svg",
        });
        expect(packs.map((p) => [p.id, p.complete])).toEqual([
            ["pack:half", false],
            ["pack:neo", true],
        ]);
        expect(defaultPieceSet(packs)).toBe("pack:neo");
        expect(defaultPieceSet(packs.filter((p) => p.name !== "neo"))).toBe("merida");
        expect(defaultPieceSet([])).toBe("merida");
    });
});

describe("sound fallback", () => {
    test("every chain ends with move", () => {
        expect(fallbackChain(["game-start"])).toEqual(["game-start", "move"]);
        expect(fallbackChain(["move-opponent"])).toEqual(["move-opponent", "move"]);
        expect(fallbackChain([])).toEqual(["move"]);
    });

    test("move events from SAN", () => {
        expect(moveSoundEvents("e4")).toEqual(["move"]);
        expect(moveSoundEvents("Nxe5")).toEqual(["capture", "move"]);
        expect(moveSoundEvents("Bxf7+")).toEqual(["check", "capture", "move"]);
        expect(moveSoundEvents("O-O-O")).toEqual(["castle", "move"]);
        expect(moveSoundEvents("exd8=Q+")).toEqual(["check", "promote", "capture", "move"]);
        expect(moveSoundEvents("Qxf7#")).toEqual(["game-end", "check", "capture", "move"]);
        expect(moveSoundEvents("Kh1", { gameOver: true })).toEqual(["game-end", "move"]);
        expect(moveSoundEvents("e5", { opponent: true })).toEqual(["move-opponent", "move"]);
    });

    test("resolves the first available file, mp3 > ogg > wav", () => {
        const files = ["move.wav", "move.mp3", "capture.ogg", "check.wav"];
        expect(resolveSoundFile(files, ["castle", "move"])).toBe("move.mp3");
        expect(resolveSoundFile(files, ["check", "capture", "move"])).toBe("check.wav");
        expect(resolveSoundFile(["move.mp3", "capture.mp3"], moveSoundEvents("Bxf7+"))).toBe(
            "capture.mp3",
        );
        expect(resolveSoundFile([], ["move"])).toBeNull();
    });

    test("understands legacy names", () => {
        const legacy = ["Move.mp3", "Capture.mp3", "Castles.mp3"];
        expect(resolveSoundFile(legacy, ["castle", "move"])).toBe("Castles.mp3");
        expect(resolveSoundFile(legacy, ["check", "move"])).toBe("Move.mp3");
        expect(coveredEvents(legacy)).toEqual(["move", "capture", "castle"]);
    });

    test("default collection is a complete bundled pack, preferring neo", () => {
        const full = ["move", "capture", "check", "castle", "promote"].map((e) => `${e}.mp3`);
        expect(isCompleteSoundPack(full)).toBe(true);
        expect(isCompleteSoundPack(full.slice(0, 4))).toBe(false);
        const packs = groupBundledSounds({
            ...Object.fromEntries(full.map((f) => [`/assets/packs/sounds/arcade/${f}`, f])),
            ...Object.fromEntries(full.map((f) => [`/assets/packs/sounds/neo/${f}`, f])),
        });
        expect(defaultSoundCollection(packs)).toBe("pack:neo");
        expect(defaultSoundCollection([])).toBe("standard");
        // neo wins as soon as it has a move sound; other packs must be complete.
        expect(
            defaultSoundCollection(
                groupBundledSounds({ "/assets/packs/sounds/neo/move-self.mp3": "m" }),
            ),
        ).toBe("pack:neo");
        expect(
            defaultSoundCollection(
                groupBundledSounds({ "/assets/packs/sounds/arcade/move.mp3": "m" }),
            ),
        ).toBe("standard");
        expect(
            defaultSoundCollection(
                groupBundledSounds({ "/assets/packs/sounds/neo/capture.mp3": "c" }),
            ),
        ).toBe("standard");
    });

    test("chess.com file names are understood", () => {
        const files = ["move-self.mp3", "move-check.mp3", "tenseconds.mp3", "capture.mp3"];
        expect(resolveSoundFile(files, ["move"])).toBe("move-self.mp3");
        expect(resolveSoundFile(files, ["check", "move"])).toBe("move-check.mp3");
        expect(resolveSoundFile(files, ["low-time"])).toBe("tenseconds.mp3");
        expect(coveredEvents(files)).toEqual(["move", "capture", "check", "low-time"]);
    });
});
