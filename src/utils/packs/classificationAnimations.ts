import type { Classification } from "@/utils/classification/types";

/**
 * Badge animations played when arriving at a classified move:
 * `assets/packs/classification-animations/<pack>/<category>.webm` (transparent
 * video, 512x384, the square spans 256 px from (76, 75); the last frame is the
 * resting badge). "neo" holds chess.com's Brilliant and Great animations that
 * Luka received for personal use.
 */
const MODULES = import.meta.glob("/assets/packs/classification-animations/*/*.{webm,WEBM}", {
    eager: true,
    query: "?url",
    import: "default",
}) as Record<string, string>;

const ANIMATIONS: Partial<Record<Classification, string>> = {};
for (const [path, url] of Object.entries(MODULES)) {
    const m = /\/classification-animations\/([^/]+)\/([^/.]+)\.webm$/i.exec(path);
    if (m && m[1].toLowerCase() === "neo") ANIMATIONS[m[2].toLowerCase() as Classification] = url;
}

export function classificationAnimationUrl(c: Classification): string | undefined {
    return ANIMATIONS[c];
}

/** Video geometry: where the board square sits inside the 512x384 frame. */
export const ANIMATION_FRAME = { width: 512, height: 384, squareX: 76, squareY: 75, square: 256 };
