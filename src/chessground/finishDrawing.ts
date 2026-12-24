import type { Api } from "@lichess-org/chessground/api";
import { getSnappedKeyAtDomPos } from "@lichess-org/chessground/board";

/**
 * Chessground works out the square under the pointer once per frame and, on release, uses
 * the last one it saw. A quick right-drag released before the next frame then ended on an
 * older square, or marked the starting square instead of drawing an arrow. This reads the
 * square from the release itself. Runs in the capture phase, before chessground's handler.
 */
export function finishDrawingAtPointer(element: HTMLElement, api: Api): () => void {
    const finish = (e: MouseEvent) => {
        const drawing = api.state.drawable.current;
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
    };
    const { ownerDocument } = element;
    ownerDocument.addEventListener("mouseup", finish, { capture: true });
    return () => ownerDocument.removeEventListener("mouseup", finish, { capture: true });
}
