import { appDataDir, documentDir, homeDir, resolve } from "@tauri-apps/api/path";
import { exists, mkdir, readDir } from "@tauri-apps/plugin-fs";

function getStoredDirectory(key: string): string | null {
    const stored = localStorage.getItem(key);
    if (!stored) return null;

    try {
        const parsed = JSON.parse(stored);
        return typeof parsed === "string" && parsed.length > 0 ? parsed : null;
    } catch {
        return null;
    }
}

async function ensureDirectory(path: string): Promise<string> {
    if (!(await exists(path))) {
        await mkdir(path, { recursive: true });
    }
    return path;
}

export async function getDatabasesDir(): Promise<string> {
    const customDir = getStoredDirectory("databases-dir");
    if (customDir) {
        return ensureDirectory(customDir);
    }

    return ensureDirectory(await resolve(await appDataDir(), "db"));
}

export async function getDocumentDir(): Promise<string> {
    const customDir = getStoredDirectory("document-dir");
    if (customDir) {
        return ensureDirectory(customDir);
    }

    let base: string;
    try {
        base = await documentDir();
    } catch {
        base = await homeDir();
    }
    return ensureDirectory(await pickDocumentDir(base));
}

/**
 * `<documents>/CookieBoard`, unless only the folder En Croissant used
 * (`<documents>/EnCroissant`) exists and holds files: then keep using it.
 */
async function pickDocumentDir(base: string): Promise<string> {
    const dir = await resolve(base, "CookieBoard");
    const legacy = await resolve(base, "EnCroissant");
    try {
        if (!(await exists(dir)) && (await exists(legacy)) && (await readDir(legacy)).length > 0) {
            return legacy;
        }
    } catch {
        // fall through to the new folder
    }
    return dir;
}

export async function getEnginesDir(): Promise<string> {
    const customDir = getStoredDirectory("engines-dir");
    if (customDir) {
        return ensureDirectory(customDir);
    }

    return ensureDirectory(await resolve(await appDataDir(), "engines"));
}

export async function getPuzzlesDir(): Promise<string> {
    const customDir = getStoredDirectory("puzzles-dir");
    if (customDir) {
        return ensureDirectory(customDir);
    }

    return ensureDirectory(await resolve(await appDataDir(), "puzzles"));
}
