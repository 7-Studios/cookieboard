import { type Classification, CLASSIFICATIONS } from "@/utils/classification/types";

/**
 * Classification icon packs: `assets/packs/classification/<pack>/<category>.<svg|png|webp>`,
 * one file per category (brilliant, great, best, excellent, good, book, inaccuracy,
 * mistake, miss, blunder). Bundled through Vite, like the piece and sound packs.
 *
 * The first complete pack in PACK_PREFERENCE wins; "cookie" (CookieBoard's own
 * SVGs) is the fallback and is always complete.
 */
export const PACK_PREFERENCE = ["neo", "chesscom", "official"] as const;
export const FALLBACK_CLASSIFICATION_PACK = "cookie";

export type ClassificationPack = {
    name: string;
    icons: Partial<Record<Classification, string>>;
};

export function groupClassificationPacks(modules: Record<string, string>): ClassificationPack[] {
    const byPack = new Map<string, ClassificationPack>();
    for (const [path, url] of Object.entries(modules)) {
        const m = /\/classification\/([^/]+)\/([^/.]+)\.(svg|png|webp)$/i.exec(path);
        if (!m) continue;
        const category = m[2].toLowerCase() as Classification;
        if (!CLASSIFICATIONS.includes(category)) continue;
        const pack = byPack.get(m[1]) ?? { name: m[1], icons: {} };
        // SVG wins over raster files of the same category.
        if (!pack.icons[category] || m[3].toLowerCase() === "svg") pack.icons[category] = url;
        byPack.set(m[1], pack);
    }
    return [...byPack.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function isCompleteClassificationPack(pack: ClassificationPack): boolean {
    return CLASSIFICATIONS.every((c) => !!pack.icons[c]);
}

/** The pack the app uses: the first complete preferred pack, else the fallback. */
export function activeClassificationPack(packs: ClassificationPack[]): ClassificationPack | null {
    for (const name of PACK_PREFERENCE) {
        const pack = packs.find((p) => p.name.toLowerCase() === name);
        if (pack && isCompleteClassificationPack(pack)) return pack;
    }
    return packs.find((p) => p.name === FALLBACK_CLASSIFICATION_PACK) ?? null;
}

const bundledIcons = import.meta.glob<string>(
    "/assets/packs/classification/*/*.{svg,png,webp,SVG,PNG,WEBP}",
    { eager: true, query: "?url", import: "default" },
);

export const CLASSIFICATION_PACKS = groupClassificationPacks(bundledIcons);

const fallback = CLASSIFICATION_PACKS.find((p) => p.name === FALLBACK_CLASSIFICATION_PACK);
const active = activeClassificationPack(CLASSIFICATION_PACKS);

/** URL of the icon for a classification (active pack, then the CookieBoard fallback). */
export function classificationIconUrl(c: Classification): string | undefined {
    return active?.icons[c] ?? fallback?.icons[c];
}

// The Neo pack contains the original badges alongside its SVG redraws.
const neoBoardIcons = groupClassificationPacks(
    Object.fromEntries(
        Object.entries(bundledIcons).filter(([path]) => /\/neo\/[^/]+\.png$/i.test(path)),
    ),
)[0];

export function classificationBoardIconUrl(c: Classification): string | undefined {
    return (
        (active?.name.toLowerCase() === "neo" ? neoBoardIcons?.icons[c] : undefined) ??
        classificationIconUrl(c)
    );
}
