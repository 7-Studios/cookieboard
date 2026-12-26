import type { Api } from "@lichess-org/chessground/api";
import { getSnappedKeyAtDomPos } from "@lichess-org/chessground/board";

/**
 * Chessground works out the square under the pointer once per frame and, on release, uses
 * the last one it saw. A quick right-drag released before the next frame then ended on an
 * older square, or marked the starting square instead of drawing an arrow. This reads the
 * square from the release itself. Runs in the capture phase, before chessground's handler.
 */
export function finishDrawingAtPointer(element: HTMLElement, api: Api): () => void {
    // Chessground groups Shift and Ctrl together. Remember the right-button
    // modifier at press time, even when the key is released before the mouse.
    let brush: "green" | "red" | "blue" | "yellow" | undefined;
    const start = (e: MouseEvent) => {
        brush = undefined;
        if (e.button === 2) {
            brush = e.shiftKey
                ? "yellow"
                : e.altKey
                  ? "blue"
                  : e.ctrlKey || e.metaKey
                    ? "red"
                    : "green";
        }
    };
    const finish = (e: MouseEvent) => {
        const drawing = api.state.drawable.current;
        const selected = brush;
        brush = undefined;
        if (!drawing) return;
        api.state.dom.bounds.clear();
        const pos: [number, number] = [e.clientX, e.clientY];
        const under = api.getKeyAtDomPos(pos);
        const square =
            under && drawing.snapToValidMove
                ? getSnappedKeyAtDomPos(
                      drawing.orig,
                      pos,
                      api.state.orientation === "white",
                      api.state.dom.bounds(),
                  )
                : under;
        drawing.pos = pos;
        drawing.mouseSq = square;
        drawing.dest = square !== drawing.orig ? square : undefined;
        if (drawing.dest && selected) drawing.brush = selected;
    };
    element.addEventListener("mousedown", start, true);
    const { ownerDocument } = element;
    ownerDocument.addEventListener("mouseup", finish, { capture: true });
    return () => {
        element.removeEventListener("mousedown", start, true);
        ownerDocument.removeEventListener("mouseup", finish, true);
    };
}
