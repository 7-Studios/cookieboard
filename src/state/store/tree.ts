import type { DrawShape } from "@lichess-org/chessground/draw";
import { isNormal, type Move, parseUci } from "chessops";
import { INITIAL_FEN, makeFen } from "chessops/fen";
import { makeSan, parseSan } from "chessops/san";
import { type Draft, produce } from "immer";
import { createStore, type StateCreator } from "zustand";
import { persist } from "zustand/middleware";
import type { BestMoves, Outcome, Score } from "@/bindings";
import { createDebouncedSessionStorage } from "./debouncedStorage";
import { ANNOTATION_INFO, type Annotation } from "@/utils/annotation";
import { getPGN } from "@/utils/chess";
import { parseSanOrUci, positionFromFen } from "@/utils/chessops";
import { isPrefix } from "@/utils/misc";
import { getAnnotation } from "@/utils/score";
import { findMoveClassification } from "@/utils/classification/lookup";
import type { ClassifiedMove } from "@/utils/classification/types";
import { playMoveSound } from "@/utils/sound";
import {
    createNode,
    defaultTree,
    type GameHeaders,
    getNodeAtPath,
    type TreeNode,
    type TreeState,
    treeIteratorMainLine,
} from "@/utils/treeReducer";
import type { GameReport } from "@/utils/reports/format";

export interface TreeStoreState extends TreeState {
    currentNode: () => TreeNode;
    getNode: (path: number[]) => TreeNode | null;

    goToNext: () => void;
    goToPrevious: () => void;
    goToStart: () => void;
    goToEnd: () => void;
    /** `sound`: play the destination move's sound (user clicks on a move). */
    goToMove: (move: number[], opts?: { sound?: boolean }) => void;
    goToBranchStart: () => void;
    goToBranchEnd: () => void;
    nextBranch: () => void;
    previousBranch: () => void;
    nextBranching: () => void;
    previousBranching: () => void;

    goToAnnotation: (annotation: Annotation, color: "white" | "black") => void;

    makeMove: (args: {
        payload: string | Move;
        changePosition?: boolean;
        mainline?: boolean;
        clock?: number;
        changeHeaders?: boolean;
    }) => void;

    appendMove: (args: { payload: Move; clock?: number; opponent?: boolean }) => void;

    makeMoves: (args: { payload: string[]; mainline?: boolean; changeHeaders?: boolean }) => void;
    /** Brings the main line in step with a game being watched live (see `syncLiveMainline`). */
    syncLiveMoves: (moves: string[], clocks?: (number | undefined)[]) => void;
    deleteMove: (path?: number[]) => void;
    promoteVariation: (path: number[]) => void;
    promoteToMainline: (path: number[]) => void;
    copyPgn: () => void;
    copyVariationPgn: (path: number[]) => void;

    setStart: (start: number[]) => void;

    setAnnotation: (payload: Annotation) => void;
    setComment: (payload: string) => void;
    setHeaders: (payload: GameHeaders) => void;
    setResult: (payload: Outcome) => void;
    setShapes: (shapes: DrawShape[]) => void;
    setScore: (score: Score) => void;

    clearShapes: () => void;

    setFen: (fen: string) => void;

    addAnalysis: (
        analysis: {
            best: BestMoves[];
            novelty: boolean;
            is_sacrifice: boolean;
        }[],
        options?: { showVariations: boolean },
    ) => void;

    setReportInProgress: (value: boolean) => void;
    setActiveReport: (report: GameReport | null) => void;
    setLiveClassification: (key: string, move: ClassifiedMove) => void;
    setLivePending: (key: string | null) => void;

    practicePath: number[] | null;
    setPracticePath: (path: number[] | null) => void;

    setState: (state: TreeState) => void;
    reset: () => void;
    save: () => void;
}

export type TreeStore = ReturnType<typeof createTreeStore>;

const equalPaths = (a: number[], b: number[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]);

export const createTreeStore = (id?: string, initialTree?: TreeState) => {
    const stateCreator: StateCreator<TreeStoreState> = (set, get) => ({
        ...(initialTree ?? defaultTree()),

        currentNode: () => getNodeAtPath(get().root, get().position),
        getNode: (path: number[]) => getNodeAtPath(get().root, path),

        practicePath: null,
        setPracticePath: (path) => set({ practicePath: path }),

        setState: (state) => {
            set(() => state);
        },

        reset: () =>
            set(() => {
                return defaultTree();
            }),

        save: () => {
            set((state) => ({
                ...state,
                dirty: false,
            }));
        },

        setFen: (fen) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    state.root = defaultTree(fen).root;
                    state.position = [];
                }),
            ),

        goToNext: () =>
            set((state) => {
                const { practicePath } = state;

                // In practice mode, block navigation past the drill position
                if (practicePath && state.position.length >= practicePath.length) {
                    return state;
                }

                // In practice mode, follow the drill path; otherwise take first child
                const childIndex = practicePath ? practicePath[state.position.length] : 0;

                const node = getNodeAtPath(state.root, state.position);
                if (!node || !node.children[childIndex]?.move) return state;
                const child = node.children[childIndex];
                const san = child.san;
                if (!san) return state;
                // A Brilliant move gets its own cue (played with its badge animation).
                const brilliant =
                    findMoveClassification(state.report, child.halfMoves, child.fen)
                        ?.classification === "brilliant";
                if (!brilliant) playMoveSound(san);
                return {
                    ...state,
                    position: [...state.position, childIndex],
                };
            }),
        goToPrevious: () =>
            set((state) => ({
                ...state,
                position: state.position.slice(0, -1),
            })),

        goToAnnotation: (annotation, color) =>
            set(
                produce((state) => {
                    const colorN = color === "white" ? 1 : 0;

                    let p: number[] = state.position;
                    let node = getNodeAtPath(state.root, p);
                    while (true) {
                        if (node.children.length === 0) {
                            p = [];
                        } else {
                            p.push(0);
                        }

                        node = getNodeAtPath(state.root, p);

                        if (
                            node.annotations.includes(annotation) &&
                            node.halfMoves % 2 === colorN
                        ) {
                            break;
                        }
                    }

                    state.position = p;
                }),
            ),

        makeMove: ({ payload, changePosition, mainline, clock, changeHeaders = true }) => {
            set(
                produce((state) => {
                    if (typeof payload === "string") {
                        const node = getNodeAtPath(state.root, state.position);
                        if (!node) return;
                        const [pos] = positionFromFen(node.fen);
                        if (!pos) return;
                        const move = parseSan(pos, payload);
                        if (!move) return;
                        payload = move;
                    }
                    makeMove({
                        state,
                        move: payload,
                        last: false,
                        changePosition,
                        changeHeaders,
                        mainline,
                        clock,
                    });
                }),
            );
        },

        appendMove: ({ payload, clock, opponent }) =>
            set(
                produce((state) => {
                    makeMove({ state, move: payload, last: true, clock, opponent });
                }),
            ),

        makeMoves: ({ payload, mainline, changeHeaders = true }) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    const node = getNodeAtPath(state.root, state.position);
                    const [pos] = positionFromFen(node.fen);
                    if (!pos) return;
                    for (const [i, move] of payload.entries()) {
                        const m = parseSanOrUci(pos, move);
                        if (!m) return;
                        pos.play(m);
                        makeMove({
                            state,
                            move: m,
                            last: false,
                            mainline,
                            sound: i === payload.length - 1,
                            changeHeaders,
                        });
                    }
                }),
            ),
        syncLiveMoves: (moves, clocks) =>
            set(
                produce((state) => {
                    syncLiveMainline(state, moves, clocks);
                }),
            ),
        goToEnd: () =>
            set(
                produce((state) => {
                    const endPosition: number[] = [];
                    let currentNode = state.root;
                    while (currentNode.children.length > 0) {
                        endPosition.push(0);
                        currentNode = currentNode.children[0];
                    }
                    state.position = endPosition;
                }),
            ),
        goToStart: () =>
            set((state) => ({
                ...state,
                position: state.headers.start || [],
            })),
        goToMove: (move, opts) =>
            set((state) => {
                // Clicking a move plays that move's sound (only the destination's, so
                // a jump never plays a burst). Brilliant moves play their own cue.
                if (opts?.sound && move.length > 0 && !equalPaths(move, state.position)) {
                    const node = getNodeAtPath(state.root, move);
                    const brilliant =
                        node &&
                        findMoveClassification(state.report, node.halfMoves, node.fen)
                            ?.classification === "brilliant";
                    if (node?.san && !brilliant) playMoveSound(node.san);
                }
                return { ...state, position: move };
            }),
        goToBranchStart: () => {
            set(
                produce((state) => {
                    if (
                        state.position.length > 0 &&
                        state.position[state.position.length - 1] !== 0
                    ) {
                        state.position = state.position.slice(0, -1);
                    }

                    while (
                        state.position.length > 0 &&
                        state.position[state.position.length - 1] === 0
                    ) {
                        state.position = state.position.slice(0, -1);
                    }
                }),
            );
        },

        goToBranchEnd: () => {
            set(
                produce((state) => {
                    let currentNode = getNodeAtPath(state.root, state.position);
                    while (currentNode.children.length > 0) {
                        state.position.push(0);
                        currentNode = currentNode.children[0];
                    }
                }),
            );
        },

        nextBranch: () =>
            set(
                produce((state) => {
                    if (state.position.length === 0) return;

                    const parent = getNodeAtPath(state.root, state.position.slice(0, -1));
                    const branchIndex = state.position[state.position.length - 1];
                    const node = parent.children[branchIndex];

                    // Makes the navigation more fluid and compatible with next/previous branching
                    if (node.children.length >= 2 && parent.children.length <= 1) {
                        state.position.push(0);
                    }

                    state.position = [
                        ...state.position.slice(0, -1),
                        (branchIndex + 1) % parent.children.length,
                    ];
                }),
            ),
        previousBranch: () =>
            set(
                produce((state) => {
                    if (state.position.length === 0) return;

                    const parent = getNodeAtPath(state.root, state.position.slice(0, -1));
                    const branchIndex = state.position[state.position.length - 1];
                    const node = parent.children[branchIndex];

                    // Makes the navigation more fluid and compatible with next/previous branching
                    if (node.children.length >= 2 && parent.children.length <= 1) {
                        state.position.push(0);
                    }

                    state.position = [
                        ...state.position.slice(0, -1),
                        (branchIndex + parent.children.length - 1) % parent.children.length,
                    ];
                }),
            ),

        nextBranching: () =>
            set(
                produce((state) => {
                    let node = getNodeAtPath(state.root, state.position);
                    let branchCount = node.children.length;

                    if (branchCount === 0) return;

                    do {
                        state.position.push(0);
                        node = node.children[0];
                        branchCount = node.children.length;
                    } while (branchCount === 1);
                }),
            ),

        previousBranching: () =>
            set(
                produce((state) => {
                    let node = getNodeAtPath(state.root, state.position);
                    let branchCount = node.children.length;

                    if (state.position.length === 0) return;

                    do {
                        state.position = state.position.slice(0, -1);
                        node = getNodeAtPath(state.root, state.position);
                        branchCount = node.children.length;
                    } while (branchCount === 1 && state.position.length > 0);
                }),
            ),

        deleteMove: (path) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    deleteMove(state, path ?? state.position);
                }),
            ),
        promoteVariation: (path) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    promoteVariation(state, path);
                }),
            ),
        promoteToMainline: (path) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    let p = path;
                    while (p.some((v) => v !== 0)) {
                        promoteVariation(state, p);
                        p = state.position;
                    }
                }),
            ),
        copyVariationPgn: (path) => {
            const { root } = get();
            const pgn = getPGN(root, {
                headers: null,
                comments: false,
                extraMarkups: false,
                glyphs: true,
                variations: false,
                path,
            });
            navigator.clipboard.writeText(pgn);
        },
        copyPgn: () => {
            const { root, headers } = get();
            const pgn = getPGN(root, {
                headers,
                comments: true,
                extraMarkups: true,
                glyphs: true,
                variations: true,
            });
            navigator.clipboard.writeText(pgn);
        },
        setStart: (start) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    state.headers.start = start;
                }),
            ),
        setAnnotation: (payload) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    const node = getNodeAtPath(state.root, state.position);
                    if (node) {
                        if (node.annotations.includes(payload)) {
                            node.annotations = node.annotations.filter((a) => a !== payload);
                        } else {
                            const newAnnotations = node.annotations.filter(
                                (a) =>
                                    !ANNOTATION_INFO[a].group ||
                                    ANNOTATION_INFO[a].group !== ANNOTATION_INFO[payload].group,
                            );
                            node.annotations = [...newAnnotations, payload].sort((a, b) =>
                                ANNOTATION_INFO[a].nag > ANNOTATION_INFO[b].nag ? 1 : -1,
                            );
                        }
                    }
                }),
            ),
        setComment: (payload) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    const node = getNodeAtPath(state.root, state.position);
                    if (node) {
                        node.comment = payload;
                    }
                }),
            ),
        setHeaders: (headers) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    state.headers = headers;
                    if (headers.fen && headers.fen !== state.root.fen) {
                        state.root = defaultTree(headers.fen).root;
                        state.position = [];
                    }
                }),
            ),
        setResult: (result) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    state.headers.result = result;
                }),
            ),
        setShapes: (shapes) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    setShapes(state, shapes);
                }),
            ),
        setScore: (score) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    const node = getNodeAtPath(state.root, state.position);
                    if (node) {
                        node.score = score;
                    }
                }),
            ),
        addAnalysis: (analysis, options) =>
            set(
                produce((state) => {
                    state.dirty = true;
                    addAnalysis(state, analysis, options);
                }),
            ),

        setActiveReport: (report) => {
            set(
                produce((state: Draft<TreeStoreState>) => {
                    state.report.active = report as Draft<GameReport> | null;
                }),
            );
        },

        setLiveClassification: (key, move) => {
            set(
                produce((state: Draft<TreeStoreState>) => {
                    state.report.live = {
                        ...state.report.live,
                        [key]: move as Draft<ClassifiedMove>,
                    };
                    if (state.report.livePending === key) state.report.livePending = null;
                }),
            );
        },

        setLivePending: (key) => {
            set(
                produce((state: Draft<TreeStoreState>) => {
                    state.report.livePending = key;
                }),
            );
        },

        setReportInProgress: (value: boolean) => {
            set(
                produce((state: Draft<TreeStoreState>) => {
                    state.report.inProgress = value;
                }),
            );
        },

        clearShapes: () =>
            set(
                produce((state) => {
                    const node = getNodeAtPath(state.root, state.position);
                    if (node && node.shapes.length > 0) {
                        state.dirty = true;
                        node.shapes = [];
                    }
                }),
            ),
    });

    if (id) {
        return createStore<TreeStoreState>()(
            persist(stateCreator, {
                name: id,
                storage: createDebouncedSessionStorage<TreeStoreState>(),
            }),
        );
    }

    return createStore<TreeStoreState>()(stateCreator);
};

/**
 * Makes the main line match the moves of a game being watched live (SAN or UCI,
 * from the start position), with clocks in milliseconds. Moves already there are
 * kept; a new move goes in front of its siblings, so anything the viewer explored
 * from that position becomes a variation. The board follows the game only when the
 * viewer was at the end of the main line. Returns how many moves were added.
 */
export function syncLiveMainline(
    state: Draft<TreeState>,
    moves: string[],
    clocks?: (number | undefined)[],
): number {
    const endBefore = Array.from(treeIteratorMainLine(state.root)).pop()!.position;
    const following =
        state.position.length === endBefore.length && state.position.every((p) => p === 0);
    const [pos] = positionFromFen(state.root.fen);
    if (!pos) return 0;
    let node = state.root;
    const path: number[] = [];
    let added = 0;
    let lastSan: string | null = null;
    for (const [i, raw] of moves.entries()) {
        const move = parseSanOrUci(pos, raw);
        if (!move) break;
        const san = makeSan(pos, move);
        pos.play(move);
        const clock = clocks?.[i];
        const index = node.children.findIndex((n) => n.san === san);
        if (index === -1) {
            node.children.unshift(
                createNode({
                    fen: makeFen(pos.toSetup()),
                    move,
                    san,
                    halfMoves: node.halfMoves + 1,
                    clock,
                }),
            );
            added++;
            lastSan = san;
        } else {
            if (index > 0) {
                const [existing] = node.children.splice(index, 1);
                node.children.unshift(existing);
                added++;
                lastSan = san;
            }
            if (clock !== undefined) node.children[0].clock = clock / 1000;
        }
        node = node.children[0];
        path.push(0);
    }
    if (added > 0 && following) {
        state.position = path;
        // A burst (the first load, a reconnect) stays quiet; one or two moves play.
        if (added <= 2 && lastSan) playMoveSound(lastSan, { gameOver: pos.isEnd() });
    }
    return added;
}

function makeMove({
    state,
    move,
    last,
    changePosition = true,
    changeHeaders = true,
    mainline = false,
    clock,
    sound = true,
    opponent = false,
}: {
    state: TreeState;
    move: Move;
    last: boolean;
    changePosition?: boolean;
    changeHeaders?: boolean;
    mainline?: boolean;
    clock?: number;
    sound?: boolean;
    /** The move was played by the opponent (engine) in a game: plays move-opponent. */
    opponent?: boolean;
}) {
    const mainLine = Array.from(treeIteratorMainLine(state.root));
    const position = last ? mainLine[mainLine.length - 1].position : state.position;
    const moveNode = getNodeAtPath(state.root, position);
    if (!moveNode) return;
    const [pos] = positionFromFen(moveNode.fen);
    if (!pos) return;
    const san = makeSan(pos, move);
    if (san === "--") return; // invalid move
    pos.play(move);
    if (sound) {
        playMoveSound(san, { gameOver: pos.isEnd(), opponent });
    }
    const newFen = makeFen(pos.toSetup());
    const i = moveNode.children.findIndex((n) => n.san === san);

    // The Result tag describes the game, i.e. its main line. A move only sets it
    // when it extends the main line of a game whose result is still open: a mate
    // found in a variation (or an engine line added from the analysis panel) must
    // not turn a resigned game into a win.
    const onMainLine =
        position.every((p) => p === 0) &&
        (i === 0 || (i === -1 && (mainline || moveNode.children.length === 0)));
    if (changeHeaders && onMainLine && state.headers.result === "*") {
        if (pos.isCheckmate()) {
            state.headers.result = pos.turn === "white" ? "0-1" : "1-0";
        } else if (pos.isStalemate() || pos.isInsufficientMaterial()) {
            state.headers.result = "1/2-1/2";
        } else if (isThreeFoldRepetition(state, newFen) || is50MoveRule(newFen)) {
            state.headers.result = "1/2-1/2";
        }
    }
    // A finished game (its Result is set) keeps its main line: a move played from
    // the final position starts a variation instead of extending the game. PGN has
    // no variation after the last move, so it hangs off a copy of that move
    // ("45. Qxf7 (45. Qxf7 Kg8 ...)"); later moves from the end reuse that copy.
    if (
        i === -1 &&
        !last &&
        !mainline &&
        moveNode.children.length === 0 &&
        position.length > 0 &&
        position.every((p) => p === 0) &&
        isGameFinished(state)
    ) {
        const parentPath = position.slice(0, -1);
        const parent = getNodeAtPath(state.root, parentPath);
        if (parent && moveNode.move && moveNode.san) {
            state.dirty = true;
            let copyIndex = parent.children.findIndex(
                (n, idx) => idx > 0 && n.san === moveNode.san,
            );
            if (copyIndex === -1) {
                parent.children.push(
                    createNode({
                        fen: moveNode.fen,
                        move: moveNode.move,
                        san: moveNode.san,
                        halfMoves: moveNode.halfMoves,
                    }),
                );
                copyIndex = parent.children.length - 1;
            }
            const copy = parent.children[copyIndex];
            let childIndex = copy.children.findIndex((n) => n.san === san);
            if (childIndex === -1) {
                copy.children.push(
                    createNode({
                        fen: newFen,
                        move,
                        san,
                        halfMoves: moveNode.halfMoves + 1,
                        clock,
                    }),
                );
                childIndex = copy.children.length - 1;
            }
            if (changePosition) {
                state.position = [...parentPath, copyIndex, childIndex];
            }
            return;
        }
    }
    if (i !== -1) {
        if (changePosition) {
            if (state.position === position) {
                state.position.push(i);
            } else {
                state.position = [...position, i];
            }
        }
    } else {
        state.dirty = true;
        const newMoveNode = createNode({
            fen: newFen,
            move,
            san,
            halfMoves: moveNode.halfMoves + 1,
            clock,
        });
        if (mainline) {
            moveNode.children.unshift(newMoveNode);
        } else {
            moveNode.children.push(newMoveNode);
        }
        if (changePosition) {
            if (state.position === position) {
                if (mainline) {
                    state.position.push(0);
                } else {
                    state.position.push(moveNode.children.length - 1);
                }
            } else {
                state.position = [...position, moveNode.children.length - 1];
            }
        }
    }
}

/** The game has a result (resigned, mated, agreed...), so its main line is closed. */
function isGameFinished(state: TreeState): boolean {
    const result = state.headers.result;
    return !!result && result !== "*";
}

function getBoardState(fen: string): string {
    return fen.split(" ").slice(0, 4).join(" ");
}

function isThreeFoldRepetition(state: TreeState, fen: string): boolean {
    const targetState = getBoardState(fen);
    let matchCount = 0;

    if (getBoardState(INITIAL_FEN) === targetState) {
        matchCount++;
    }

    let node = state.root;
    for (const i of state.position) {
        node = node.children[i];
        if (getBoardState(node.fen) === targetState) {
            matchCount++;
            if (matchCount >= 2) return true;
        }
    }

    return false;
}

function is50MoveRule(fen: string) {
    const halfmoveClock = Number.parseInt(fen.trim().split(/\s+/)[4], 10);
    return halfmoveClock >= 100;
}

function deleteMove(state: TreeState, path: number[]) {
    const node = getNodeAtPath(state.root, path);
    if (!node) return;
    const parent = getNodeAtPath(state.root, path.slice(0, -1));
    if (!parent) return;
    const index = parent.children.findIndex((n) => n === node);
    parent.children.splice(index, 1);
    if (isPrefix(path, state.position)) {
        state.position = path.slice(0, -1);
    } else if (isPrefix(path.slice(0, -1), state.position)) {
        if (state.position[path.length - 1] > index) {
            state.position[path.length - 1] -= 1;
        }
    }
    if (state.headers.start && isPrefix(path, state.headers.start)) {
        state.headers.start = undefined;
    } else if (
        state.headers.start &&
        isPrefix(path.slice(0, -1), state.headers.start) &&
        state.headers.start[path.length - 1] > index
    ) {
        state.headers.start[path.length - 1] -= 1;
    }
}

function promoteVariation(state: TreeState, path: number[]) {
    // get last element different from 0
    const i = path.findLastIndex((v) => v !== 0);
    if (i === -1) return state;

    const v = path[i];
    const promotablePath = path.slice(0, i);
    const node = getNodeAtPath(state.root, promotablePath);
    if (!node) return state;
    node.children.unshift(node.children.splice(v, 1)[0]);
    state.position = path;
    state.position[i] = 0;
}

function setShapes(state: TreeState, shapes: DrawShape[]) {
    const node = getNodeAtPath(state.root, state.position);
    if (!node) return state;

    // chessground appends the shape just drawn at the end of its list.
    const shape = shapes[shapes.length - 1];
    if (shape) {
        const index = node.shapes.findIndex((s) => s.orig === shape.orig && s.dest === shape.dest);

        if (index !== -1) {
            node.shapes.splice(index, 1);
        } else {
            node.shapes.push(shape);
        }
    } else {
        node.shapes = [];
    }

    return state;
}

function addAnalysis(
    state: TreeState,
    analysis: {
        best: BestMoves[];
        novelty: boolean;
        is_sacrifice: boolean;
    }[],
    options?: { showVariations: boolean },
) {
    let cur = state.root;
    let i = 0;
    let parent: TreeNode | undefined;

    while (cur !== undefined && i < analysis.length) {
        const [pos] = positionFromFen(cur.fen);
        if (pos && !pos.isEnd() && analysis[i].best.length > 0) {
            cur.score = analysis[i].best[0].score;
            let prevScore = null;
            let prevprevScore = null;
            let prevMoves: BestMoves[] = [];
            if (i > 0) {
                prevScore = analysis[i - 1].best[0].score;
                prevMoves = analysis[i - 1].best;
            }
            if (i > 1) {
                prevprevScore = analysis[i - 2].best[0].score;
            }
            const curScore = analysis[i].best[0].score;
            const color = cur.halfMoves % 2 === 1 ? "white" : "black";
            const annotation = getAnnotation(
                prevprevScore?.value || null,
                prevScore?.value || null,
                curScore.value,
                color,
                prevMoves,
                analysis[i].is_sacrifice,
                cur.san || "",
            );
            if (annotation) {
                cur.annotations = [...cur.annotations, annotation];

                if (
                    options?.showVariations &&
                    (annotation === "??" || annotation === "?" || annotation === "?!") &&
                    parent &&
                    i > 0 &&
                    analysis[i - 1].best.length > 0
                ) {
                    const bestMoveUci = analysis[i - 1].best[0].uciMoves[0];
                    const [parentPos] = positionFromFen(parent.fen);
                    if (parentPos) {
                        const bestMove = parseUci(bestMoveUci);
                        if (bestMove) {
                            const existingChild = parent.children.find(
                                (c) =>
                                    c.move &&
                                    isNormal(c.move) &&
                                    isNormal(bestMove) &&
                                    c.move.from === bestMove.from &&
                                    c.move.to === bestMove.to &&
                                    c.move.promotion === bestMove.promotion,
                            );

                            if (!existingChild) {
                                const san = makeSan(parentPos, bestMove);
                                parentPos.play(bestMove);
                                const newFen = makeFen(parentPos.toSetup());
                                const variationNode = createNode({
                                    fen: newFen,
                                    move: bestMove,
                                    san,
                                    halfMoves: parent.halfMoves + 1,
                                });

                                let currentVarNode = variationNode;
                                const currentVarPos = parentPos;

                                const pv = analysis[i - 1].best[0].uciMoves;
                                if (pv.length > 1) {
                                    for (let j = 1; j < Math.min(pv.length, 10); j++) {
                                        const nextMoveUci = pv[j];
                                        const nextMove = parseUci(nextMoveUci);
                                        if (nextMove) {
                                            const nextSan = makeSan(currentVarPos, nextMove);
                                            currentVarPos.play(nextMove);
                                            const nextFen = makeFen(currentVarPos.toSetup());
                                            const nextNode = createNode({
                                                fen: nextFen,
                                                move: nextMove,
                                                san: nextSan,
                                                halfMoves: currentVarNode.halfMoves + 1,
                                            });
                                            currentVarNode.children.push(nextNode);
                                            currentVarNode = nextNode;
                                        }
                                    }
                                }

                                parent.children.push(variationNode);
                            }
                        }
                    }
                }
            }
            if (analysis[i].novelty) {
                cur.annotations = [...cur.annotations, "N"];
            }
            cur.annotations = [...new Set(cur.annotations)];
            cur.annotations.sort((a, b) =>
                ANNOTATION_INFO[a].nag > ANNOTATION_INFO[b].nag ? 1 : -1,
            );
        }
        parent = cur;
        cur = cur.children[0];
        i++;
    }
}
