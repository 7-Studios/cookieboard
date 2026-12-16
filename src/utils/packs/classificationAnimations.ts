import { platform } from "@tauri-apps/plugin-os";
import type { Classification } from "@/utils/classification/types";

/**
 * Badge animations played when arriving at a classified move:
 * `assets/packs/classification-animations/<pack>/<category>.{webm,mov}`
 * (transparent video, 512x384; the last frame is the resting badge). "neo" holds
 * chess.com's Brilliant and Great animations that Luka received for personal use.
 *
 * Two encodings of the same clip: WebKit (macOS) plays VP9 WebM but drops its
 * alpha channel, so the clip shows on a black box there. macOS gets the HEVC
 * with alpha `.mov` (hvc1) instead; WebView2/Chromium keeps the WebM.
 */
const MODULES = import.meta.glob(
    "/assets/packs/classification-animations/*/*.{webm,WEBM,mov,MOV}",
    {
        eager: true,
        query: "?url",
        import: "default",
    },
) as Record<string, string>;

const PREFERRED_EXT = (() => {
    try {
        return platform() === "macos" ? "mov" : "webm";
    } catch {
        return "webm";
    }
})();

const ANIMATIONS: Partial<Record<Classification, string>> = {};
const FALLBACK: Partial<Record<Classification, string>> = {};
for (const [path, url] of Object.entries(MODULES)) {
    const m = /\/classification-animations\/([^/]+)\/([^/.]+)\.(webm|mov)$/i.exec(path);
    if (!m || m[1].toLowerCase() !== "neo") continue;
    const key = m[2].toLowerCase() as Classification;
    if (m[3].toLowerCase() === PREFERRED_EXT) ANIMATIONS[key] = url;
    else FALLBACK[key] = url;
}

export function classificationAnimationUrl(c: Classification): string | undefined {
    return ANIMATIONS[c] ?? FALLBACK[c];
}

/**
 * Video geometry: where the board square sits inside the 512x384 frame. Measured
 * from the decoded frames (alpha over black and white backgrounds): in both
 * Brilliant and Great the colored square covers pixels 76..331 on both axes
 * (256 px, sharp edges, alpha 0.64).
 */
export const ANIMATION_FRAME = { width: 512, height: 384, squareX: 76, squareY: 76, square: 256 };
