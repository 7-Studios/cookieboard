import type { MatePiece, MateTable } from "./mateTable";

const tables = new Map<string, Promise<MateTable>>();

/** The table of a drill, solved once per run of the app in a background worker. */
export function loadMateTable(pieces: MatePiece[]): Promise<MateTable> {
    const key = pieces.join("+");
    let table = tables.get(key);
    if (!table) {
        table = new Promise<MateTable>((resolve, reject) => {
            const worker = new Worker(new URL("./mateTable.worker.ts", import.meta.url), {
                type: "module",
            });
            worker.onmessage = (event: MessageEvent<MateTable>) => {
                resolve(event.data);
                worker.terminate();
            };
            worker.onerror = (event) => {
                reject(new Error(event.message));
                worker.terminate();
                tables.delete(key);
            };
            worker.postMessage(pieces);
        });
        tables.set(key, table);
    }
    return table;
}
