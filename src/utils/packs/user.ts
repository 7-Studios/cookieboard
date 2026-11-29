import { appDataDir, join } from "@tauri-apps/api/path";
import { BaseDirectory, exists, mkdir, readDir, readFile } from "@tauri-apps/plugin-fs";
import { openPath } from "@tauri-apps/plugin-opener";
import { buildPieceCss, type PieceCode, parsePiecePack } from "./pieces";

const options = { baseDir: BaseDirectory.AppData };

export type PackKind = "pieces" | "sounds";

export interface UserPack {
    name: string;
    id: string;
    files: string[];
}

/** Lists `<app data>/<kind>/<name>/` folders and their files. */
export async function listUserPacks(kind: PackKind): Promise<UserPack[]> {
    if (!(await exists(kind, options))) return [];
    const packs: UserPack[] = [];
    for (const dir of await readDir(kind, options)) {
        if (!dir.isDirectory) continue;
        const files = (await readDir(`${kind}/${dir.name}`, options))
            .filter((f) => f.isFile)
            .map((f) => f.name);
        packs.push({ name: dir.name, id: `user:${dir.name}`, files });
    }
    return packs.sort((a, b) => a.name.localeCompare(b.name));
}

const MIME: Record<string, string> = {
    svg: "image/svg+xml",
    png: "image/png",
    mp3: "audio/mpeg",
    webm: "audio/webm",
    ogg: "audio/ogg",
    wav: "audio/wav",
};

const blobCache = new Map<string, string>();

/** Object URL for a file in a user pack (works on every platform, no asset protocol). */
export async function userPackFileUrl(kind: PackKind, pack: string, file: string): Promise<string> {
    const key = `${kind}/${pack}/${file}`;
    const cached = blobCache.get(key);
    if (cached) return cached;
    const bytes = await readFile(key, options);
    const ext = file.split(".").pop()?.toLowerCase() ?? "";
    const url = URL.createObjectURL(
        new Blob([bytes], { type: MIME[ext] ?? "application/octet-stream" }),
    );
    blobCache.set(key, url);
    return url;
}

export function clearUserPackCache() {
    for (const url of blobCache.values()) URL.revokeObjectURL(url);
    blobCache.clear();
}

/** CSS for a user piece pack, or null when it is missing pieces. */
export async function loadUserPieceCss(pack: UserPack): Promise<string | null> {
    const parsed = parsePiecePack(pack.files);
    if (!parsed.complete) return null;
    const urls: Partial<Record<PieceCode, string>> = {};
    for (const [code, file] of Object.entries(parsed.files)) {
        urls[code as PieceCode] = await userPackFileUrl("pieces", pack.name, file);
    }
    return buildPieceCss(urls);
}

/** Creates `<app data>/<kind>` if needed and opens it in the file manager. */
export async function openUserPackFolder(kind: PackKind): Promise<void> {
    await mkdir(kind, { ...options, recursive: true });
    await openPath(await join(await appDataDir(), kind));
}
