import type { Api } from "@lichess-org/chessground/api";
import { describe, expect, test, vi } from "vitest";
import { boardCursor, dropOutcome, isIllegalDrop, squareUnder } from "@/chessground/Chessground";

// Hoisted above the imports by vitest.
vi.mock("@/utils/sound", () => ({ playSoundEvent: vi.fn() }));

type Piece = { color: "white" | "black"; role: string };

/** Minimal chessground api: only the state fields these helpers read. */
function fakeApi(opts: {
    pieces?: Record<string, Piece>;
    keyAt?: string;
    turnColor?: "white" | "black";
    movableColor?: "white" | "black" | "both" | undefined;
    dests?: Record<string, string[]>;
    drag?: { orig: string; started?: boolean; newPiece?: boolean } | null;
    drawing?: boolean;
    viewOnly?: boolean;
    free?: boolean;
    premove?: boolean;
}): Api {
    const state = {
        pieces: new Map(Object.entries(opts.pieces ?? {})),
        turnColor: opts.turnColor ?? "white",
        viewOnly: !!opts.viewOnly,
        movable: {
            color: "movableColor" in opts ? opts.movableColor : "white",
            free: !!opts.free,
            dests: new Map(Object.entries(opts.dests ?? {})),
        },
        premovable: { enabled: !!opts.premove },
        draggable: { current: opts.drag ? { started: true, ...opts.drag } : undefined },
        drawable: { current: opts.drawing ? {} : undefined },
    };
    return { state, getKeyAtDomPos: () => opts.keyAt } as unknown as Api;
}

const pos = { clientX: 0, clientY: 0, buttons: 0 };
const wp: Piece = { color: "white", role: "pawn" };
const bp: Piece = { color: "black", role: "pawn" };

describe("board cursor", () => {
    test("open hand over a piece that can move, nothing elsewhere", () => {
        const pieces = { e2: wp, e7: bp };
        expect(boardCursor(fakeApi({ pieces, keyAt: "e2" }), pos)).toBe("grab");
        expect(boardCursor(fakeApi({ pieces, keyAt: "e4" }), pos)).toBe("");
        expect(boardCursor(fakeApi({ pieces, keyAt: "e7" }), pos)).toBe("");
        expect(boardCursor(fakeApi({ pieces, keyAt: "e7", movableColor: "both" }), pos)).toBe(
            "grab",
        );
    });

    test("closed hand while dragging, nothing while drawing or view-only", () => {
        const pieces = { e2: wp };
        expect(boardCursor(fakeApi({ pieces, keyAt: "e2", drag: { orig: "e2" } }), pos)).toBe(
            "grabbing",
        );
        expect(boardCursor(fakeApi({ pieces, keyAt: "e2", drawing: true }), pos)).toBe("");
        expect(boardCursor(fakeApi({ pieces, keyAt: "e2" }), { ...pos, buttons: 2 })).toBe("");
        expect(boardCursor(fakeApi({ pieces, keyAt: "e2", viewOnly: true }), pos)).toBe("");
        expect(boardCursor(fakeApi({ pieces, keyAt: "e2", movableColor: undefined }), pos)).toBe(
            "",
        );
    });
});

describe("illegal drop", () => {
    test("the other side's pieces can be dragged but go back (no dests)", () => {
        const api = fakeApi({
            pieces: { e2: wp, e7: bp },
            dests: { e2: ["e3", "e4"] },
            drag: { orig: "e7" },
            movableColor: "both",
            keyAt: "e5",
        });
        expect(isIllegalDrop(api, pos)).toBe(true);
        expect(dropOutcome(api, pos)).toEqual({ kind: "back", onBoard: true });
        expect(
            boardCursor(fakeApi({ pieces: { e7: bp }, keyAt: "e7", movableColor: "both" }), pos),
        ).toBe("grab");
    });

    test("drop outcomes", () => {
        const base2 = { pieces: { e2: wp }, dests: { e2: ["e4"] }, drag: { orig: "e2" } };
        expect(dropOutcome(fakeApi({ ...base2, keyAt: "e4" }), pos)?.kind).toBe("move");
        expect(dropOutcome(fakeApi({ ...base2, keyAt: undefined }), pos)).toEqual({
            kind: "back",
            onBoard: false,
        });
        expect(dropOutcome(fakeApi({ ...base2, keyAt: "e4", drag: null }), pos)).toBeNull();
    });

    const base = { pieces: { e2: wp }, dests: { e2: ["e3", "e4"] }, drag: { orig: "e2" } };

    test("dropping on a square the piece cannot reach", () => {
        expect(isIllegalDrop(fakeApi({ ...base, keyAt: "e5" }), pos)).toBe(true);
    });

    test("legal targets, the origin square and off-board drops are not illegal", () => {
        expect(isIllegalDrop(fakeApi({ ...base, keyAt: "e4" }), pos)).toBe(false);
        expect(isIllegalDrop(fakeApi({ ...base, keyAt: "e2" }), pos)).toBe(false);
        expect(isIllegalDrop(fakeApi({ ...base, keyAt: undefined }), pos)).toBe(false);
    });

    test("premoves, free mode, unstarted drags and other states are left to chessground", () => {
        expect(
            isIllegalDrop(
                fakeApi({ ...base, keyAt: "e5", turnColor: "black", premove: true }),
                pos,
            ),
        ).toBe(false);
        expect(isIllegalDrop(fakeApi({ ...base, keyAt: "e5", free: true }), pos)).toBe(false);
        expect(
            isIllegalDrop(
                fakeApi({ ...base, keyAt: "e5", drag: { orig: "e2", started: false } }),
                pos,
            ),
        ).toBe(false);
        expect(isIllegalDrop(fakeApi({ ...base, keyAt: "e5", drag: null }), pos)).toBe(false);
        expect(isIllegalDrop(fakeApi({ ...base, keyAt: "e5", viewOnly: true }), pos)).toBe(false);
    });
});

describe("dragged piece outline", () => {
    const bounds = { left: 100, top: 50, width: 480, height: 480 };

    test("follows the square under the pointer", () => {
        expect(squareUnder(bounds, { clientX: 101, clientY: 51 })).toEqual([0, 0]);
        expect(squareUnder(bounds, { clientX: 345, clientY: 500 })).toEqual([4, 7]);
    });

    test("stays on the nearest square off the board", () => {
        expect(squareUnder(bounds, { clientX: 20, clientY: 200 })).toEqual([0, 2]);
        expect(squareUnder(bounds, { clientX: 580, clientY: 900 })).toEqual([7, 7]);
    });
});
