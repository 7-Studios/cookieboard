import { buildMateTable, type MatePiece, type MateTable } from "./mateTable";

/** Solving a four-piece ending takes seconds: too long for the interface thread. */
self.onmessage = (event: MessageEvent<MatePiece[]>) => {
    const table = buildMateTable(event.data);
    const buffers = (t: MateTable): ArrayBuffer[] => [
        t.white.buffer as ArrayBuffer,
        t.black.buffer as ArrayBuffer,
    ];
    const all = [...buffers(table), ...table.after.flatMap((t) => (t ? buffers(t) : []))];
    self.postMessage(table, { transfer: all });
};
