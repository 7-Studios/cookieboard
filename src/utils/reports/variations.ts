import { findClassifiedMove } from "@/utils/classification/lookup";
import { isPrefix } from "@/utils/misc";
import type { TreeNode } from "@/utils/treeReducer";
import type { GameReport } from "./format";

// Keep original child indices so that clicking a filtered line still navigates to it.
export function visibleVariations(
    parent: TreeNode,
    path: number[],
    position: number[],
    report?: GameReport | null,
) {
    if (parent.children.length < 2) return [];
    const played = parent.children[0];
    const active = isPrefix(path, position) ? position[path.length] : undefined;
    const review =
        report && path.every((i) => i === 0)
            ? findClassifiedMove(report, played.halfMoves, played.fen)
            : null;
    const suggestion =
        review?.classification === "miss" && report?.options?.showVariations !== false
            ? review.bestSan
            : null;
    return parent.children.flatMap((node, index) => {
        if (!index) return [];
        const visible =
            index === active ||
            (report ? suggestion && node.san === suggestion : !node.exploratory);
        return visible ? [{ node, index }] : [];
    });
}

type Segment =
    | { type: "row"; moveNumber: number; whitePath: number[]; blackPath: number[] }
    | { type: "variations"; variations: ReturnType<typeof visibleVariations>; parentPath: number[] }
    | { type: "comment"; comment: string };

export function notationSegments(
    root: TreeNode,
    position: number[],
    report: GameReport | null | undefined,
    showComments: boolean,
    showVariations: boolean,
) {
    const segments: Segment[] = [];
    let current = root;
    let path: number[] = [];
    while (current.children.length) {
        const moveNumber = Math.ceil(current.children[0].halfMoves / 2);
        const row: Extract<Segment, { type: "row" }> = {
            type: "row",
            moveNumber,
            whitePath: [],
            blackPath: [],
        };
        segments.push(row);
        // Keep both moves together, with comments and continuations below the pair.
        while (
            current.children.length &&
            Math.ceil(current.children[0].halfMoves / 2) === moveNumber
        ) {
            const child = current.children[0];
            const childPath = [...path, 0];
            if (child.halfMoves % 2) row.whitePath = childPath;
            else row.blackPath = childPath;
            if (showComments && child.comment)
                segments.push({ type: "comment", comment: child.comment });
            if (showVariations) {
                const variations = visibleVariations(current, path, position, report);
                if (variations.length)
                    segments.push({ type: "variations", variations, parentPath: path });
            }
            current = child;
            path = childPath;
        }
    }

    return segments;
}
