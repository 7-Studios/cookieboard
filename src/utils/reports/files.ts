import {
    BaseDirectory,
    exists,
    mkdir,
    readDir,
    readFile,
    readTextFile,
    remove,
    rename,
    writeFile,
    writeTextFile,
} from "@tauri-apps/plugin-fs";
import {
    type GameReport,
    reportDirectory,
    serializeReport,
    parseReport,
    reportFileName,
} from "./format";

export const options = { baseDir: BaseDirectory.AppData };
export const automaticId = "automatic";
export const isReport = (name: string) => /\.json(\.gz)?$/.test(name);
export async function readReport(path: string) {
    if (!path.endsWith(".gz")) return parseReport(await readTextFile(path, options));
    const bytes = await readFile(path, options);
    const stream = new Blob([new Uint8Array(bytes)])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
    return parseReport(await new Response(stream).text());
}

export async function reportFiles(hash: string) {
    const dir = reportDirectory(hash);
    if (!(await exists(dir, options))) return [];
    return (await readDir(dir, options))
        .filter((e) => e.isFile && isReport(e.name))
        .map((e) => dir + "/" + e.name);
}

export async function writeReport(report: GameReport, compress = true) {
    const dir = reportDirectory(report.gameHash);
    await mkdir(dir, { ...options, recursive: true });
    const json = serializeReport(report);
    const gzip = compress && typeof CompressionStream !== "undefined";
    const path = dir + "/" + reportFileName(report) + (gzip ? ".gz" : "");
    const tmp = path + "." + crypto.randomUUID() + ".tmp";
    let length = 0;
    try {
        if (gzip) {
            const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
            const bytes = await new Response(stream).arrayBuffer();
            length = bytes.byteLength;
            await writeFile(tmp, new Uint8Array(bytes), options);
        } else {
            length = new TextEncoder().encode(json).length;
            await writeTextFile(tmp, json, options);
        }
        await rename(tmp, path, {
            oldPathBaseDir: options.baseDir,
            newPathBaseDir: options.baseDir,
        });
        return length;
    } catch (e) {
        await remove(tmp, options).catch(() => {});
        throw e;
    }
}

// Only the reserved automatic filename can be reclaimed. Never remove a directory.
export async function removeDetails(hash: string, id: string) {
    if (!/^[a-f0-9]{64}$/.test(hash) || !/^[a-zA-Z0-9_-]+$/.test(id))
        throw new Error("Invalid report key");
    for (const ext of [".json.gz", ".json"]) {
        const path = reportDirectory(hash) + "/" + id + ext;
        if (await exists(path, options)) await remove(path, options);
    }
}
