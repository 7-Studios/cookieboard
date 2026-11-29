import { getVersion } from "@tauri-apps/api/app";

const APP_NAME = "CookieBoard";
/** Personal fork: say what it is based on instead of borrowing upstream's identity. */
const APP_INFO = "personal fork of En Croissant";

let userAgent = APP_NAME;

export async function initUserAgent(): Promise<void> {
    try {
        const version = await getVersion();
        userAgent = `${APP_NAME}/${version} (${APP_INFO})`;
    } catch {
        userAgent = `${APP_NAME} (${APP_INFO})`;
    }
}

export function apiHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
        "User-Agent": userAgent,
        ...extra,
    };
}
