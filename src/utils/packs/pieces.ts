/**
 * Piece packs: folders with one image per piece, named wK, wQ, wR, wB, wN, wP,
 * bK, bQ, bR, bB, bN, bP (.svg or .png, case-insensitive).
 *
 * Sources:
 * - bundled: `assets/packs/pieces/<name>/` in the repo, shipped with the app;
 * - user: `<app data>/pieces/<name>/`.
 *
 * Piece set ids: built-in Lichess sets keep their plain name ("staunty"),
 * bundled packs are "pack:<name>", user packs are "user:<name>".
 */

export const PIECE_CODES = [
    "wK",
    "wQ",
    "wR",
    "wB",
    "wN",
    "wP",
    "bK",
    "bQ",
    "bR",
    "bB",
    "bN",
    "bP",
] as const;
export type PieceCode = (typeof PIECE_CODES)[number];

const ROLE_BY_LETTER = {
    K: "king",
    Q: "queen",
    R: "rook",
    B: "bishop",
    N: "knight",
    P: "pawn",
} as const;

const EXT_PRIORITY = ["svg", "png"] as const;

export interface ParsedPiecePack {
    /** File name chosen for each piece code. */
    files: Partial<Record<PieceCode, string>>;
    missing: PieceCode[];
    complete: boolean;
}

/** Maps file names to piece codes. SVG wins over PNG when both exist. */
export function parsePiecePack(fileNames: string[]): ParsedPiecePack {
    const files: Partial<Record<PieceCode, string>> = {};
    const rank: Partial<Record<PieceCode, number>> = {};
    for (const name of fileNames) {
        const m = /^([wb])([kqrbnp])\.(svg|png)$/i.exec(name.trim());
        if (!m) continue;
        const code = `${m[1].toLowerCase()}${m[2].toUpperCase()}` as PieceCode;
        const priority = EXT_PRIORITY.indexOf(m[3].toLowerCase() as "svg" | "png");
        if (rank[code] === undefined || priority < rank[code]!) {
            files[code] = name;
            rank[code] = priority;
        }
    }
    const missing = PIECE_CODES.filter((c) => !files[c]);
    return { files, missing, complete: missing.length === 0 };
}

function cssUrl(url: string): string {
    return `url("${url.replace(/["\\\n]/g, (c) => `\\${c}`)}")`;
}

/** CSS in the same shape as public/pieces/*.css (`.pawn.white { background-image }`). */
export function buildPieceCss(urls: Partial<Record<PieceCode, string>>): string {
    return PIECE_CODES.filter((code) => urls[code])
        .map((code) => {
            const color = code[0] === "w" ? "white" : "black";
            const role = ROLE_BY_LETTER[code[1] as keyof typeof ROLE_BY_LETTER];
            return `.${role}.${color} {background-image:${cssUrl(urls[code]!)}}`;
        })
        .join("\n");
}

export interface BundledPiecePack {
    name: string;
    id: string;
    complete: boolean;
    urls: Partial<Record<PieceCode, string>>;
}

/** Groups `{ "/assets/packs/pieces/<name>/<file>": url }` entries into packs. */
export function groupBundledPieces(modules: Record<string, string>): BundledPiecePack[] {
    const byPack = new Map<string, Record<string, string>>();
    for (const [path, url] of Object.entries(modules)) {
        const m = /\/pieces\/([^/]+)\/([^/]+)$/.exec(path);
        if (!m) continue;
        const files = byPack.get(m[1]) ?? {};
        files[m[2]] = url;
        byPack.set(m[1], files);
    }
    return [...byPack.entries()]
        .map(([name, files]) => {
            const parsed = parsePiecePack(Object.keys(files));
            const urls: Partial<Record<PieceCode, string>> = {};
            for (const [code, file] of Object.entries(parsed.files)) {
                urls[code as PieceCode] = files[file];
            }
            return { name, id: `pack:${name}`, complete: parsed.complete, urls };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
}

export const BUNDLED_PIECE_PACKS: BundledPiecePack[] = groupBundledPieces(
    import.meta.glob("/assets/packs/pieces/*/*.{svg,png,SVG,PNG}", {
        eager: true,
        query: "?url",
        import: "default",
    }) as Record<string, string>,
);

/**
 * Default when no complete "neo" pack is bundled: Merida (Armando Hernandez
 * Marroquin, GPLv2+), the freely licensed set closest to chess.com's Neo look
 * (solid, shaded, rounded). Staunty/Maestro look closer but are CC BY-NC-SA.
 */
export const FALLBACK_PIECE_SET = "merida";

/** Default set: the bundled "neo" pack when all 12 files are present. */
export function defaultPieceSet(packs: BundledPiecePack[] = BUNDLED_PIECE_PACKS): string {
    const neo = packs.find((p) => p.name.toLowerCase() === "neo" && p.complete);
    return neo ? neo.id : FALLBACK_PIECE_SET;
}

export function isPackPieceSet(id: string): boolean {
    return id.startsWith("pack:") || id.startsWith("user:");
}
