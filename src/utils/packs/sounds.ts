/**
 * Sound packs. A pack is a folder of audio files named after events
 * (`move.mp3`, `capture.ogg`, …). Legacy built-in collections use
 * Move/Capture/Check/Castles and are understood too.
 *
 * Sources:
 * - legacy built-ins in `sound/<name>/` (Tauri resources);
 * - bundled packs in `assets/packs/sounds/<name>/` (shipped with the app);
 * - user packs in `<app data>/sounds/<name>/`.
 *
 * Collection ids: legacy keep their plain name ("standard"), bundled packs
 * are "pack:<name>", user packs are "user:<name>".
 */

export const SOUND_EVENTS = [
    "move",
    "move-opponent",
    "capture",
    "check",
    "castle",
    "promote",
    "game-start",
    "game-end",
    "illegal",
    "premove",
    "notify",
    "low-time",
    /** Arriving at a move the report classified as Brilliant. */
    "brilliant",
] as const;
export type SoundEvent = (typeof SOUND_EVENTS)[number];

export const SOUND_EXTENSIONS = ["mp3", "ogg", "wav", "webm"] as const;

const LEGACY_NAMES: Partial<Record<SoundEvent, string>> = {
    move: "Move",
    capture: "Capture",
    check: "Check",
    castle: "Castles",
};

/** chess.com file names, so its sound files work without renaming. */
const CHESSCOM_NAMES: Partial<Record<SoundEvent, string>> = {
    move: "move-self",
    check: "move-check",
    "low-time": "tenseconds",
};

/** Events to try, in order, for a primary event. Everything ends at "move". */
export function fallbackChain(events: SoundEvent[]): SoundEvent[] {
    const chain: SoundEvent[] = [];
    for (const e of events) {
        if (!chain.includes(e)) chain.push(e);
        if (e === "move-opponent" && !chain.includes("move")) chain.push("move");
    }
    if (!chain.includes("move")) chain.push("move");
    return chain;
}

/** Ordered events for a move given in SAN (and whether the game ended). */
export function moveSoundEvents(
    san: string,
    opts: { gameOver?: boolean; opponent?: boolean } = {},
): SoundEvent[] {
    const events: SoundEvent[] = [];
    if (opts.gameOver || san.includes("#")) events.push("game-end");
    if (san.includes("+") || san.includes("#")) events.push("check");
    if (san.includes("=")) events.push("promote");
    if (san.includes("x")) events.push("capture");
    if (san.startsWith("O-O") || san.startsWith("0-0")) events.push("castle");
    events.push(opts.opponent ? "move-opponent" : "move");
    return fallbackChain(events);
}

/**
 * Picks the file for the first event in `chain` that the pack provides.
 * File names are matched case-insensitively; mp3 wins over ogg over wav.
 */
export function resolveSoundFile(fileNames: string[], chain: SoundEvent[]): string | null {
    const byLower = new Map(fileNames.map((f) => [f.toLowerCase(), f]));
    for (const event of chain) {
        const bases = [event, LEGACY_NAMES[event], CHESSCOM_NAMES[event]].filter(
            Boolean,
        ) as string[];
        for (const base of bases) {
            for (const ext of SOUND_EXTENSIONS) {
                const hit = byLower.get(`${base}.${ext}`.toLowerCase());
                if (hit) return hit;
            }
        }
    }
    return null;
}

/** Events a pack covers without falling back. */
export function coveredEvents(fileNames: string[]): SoundEvent[] {
    return SOUND_EVENTS.filter((e) => {
        const file = resolveSoundFile(fileNames, [e]);
        return file !== null;
    });
}

/** Legacy collections shipped in `sound/` (Tauri resources). */
export const LEGACY_SOUND_COLLECTIONS: Record<string, { label: string; files: string[] }> = {
    futuristic: { label: "Futuristic", files: ["Move.mp3", "Capture.mp3", "Check.mp3"] },
    lisp: { label: "Lisp", files: ["Move.mp3", "Capture.mp3", "Check.mp3", "Castles.mp3"] },
    nes: { label: "NES", files: ["Move.mp3", "Capture.mp3", "Check.mp3"] },
    piano: { label: "Piano", files: ["Move.mp3", "Capture.mp3", "Check.mp3"] },
    robot: { label: "Robot", files: ["Move.mp3", "Capture.mp3", "Check.mp3"] },
    sfx: { label: "SFX", files: ["Move.mp3", "Capture.mp3", "Check.mp3"] },
    standard: { label: "Standard", files: ["Move.mp3", "Capture.mp3"] },
    woodland: { label: "WoodLand", files: ["Move.mp3", "Capture.mp3", "Check.mp3"] },
};

export interface BundledSoundPack {
    name: string;
    id: string;
    /** file name → URL */
    files: Record<string, string>;
}

export function groupBundledSounds(modules: Record<string, string>): BundledSoundPack[] {
    const byPack = new Map<string, Record<string, string>>();
    for (const [path, url] of Object.entries(modules)) {
        const m = /\/sounds\/([^/]+)\/([^/]+)$/.exec(path);
        if (!m) continue;
        const files = byPack.get(m[1]) ?? {};
        files[m[2]] = url;
        byPack.set(m[1], files);
    }
    return [...byPack.entries()]
        .map(([name, files]) => ({ name, id: `pack:${name}`, files }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

export const BUNDLED_SOUND_PACKS: BundledSoundPack[] = groupBundledSounds(
    import.meta.glob("/assets/packs/sounds/*/*.{mp3,ogg,wav,webm,MP3,OGG,WAV,WEBM}", {
        eager: true,
        query: "?url",
        import: "default",
    }) as Record<string, string>,
);

export const FALLBACK_SOUND_COLLECTION = "standard";

/** A pack is "complete" for defaulting when it has move, capture, check, castle and promote. */
export function isCompleteSoundPack(fileNames: string[]): boolean {
    const covered = coveredEvents(fileNames);
    return (["move", "capture", "check", "castle", "promote"] as const).every((e) =>
        covered.includes(e),
    );
}

const PREFERRED_SOUND_PACKS = ["default", "neo", "chesscom"];

/**
 * Default: a bundled Default/neo/chesscom pack as soon as it has a move sound (the
 * events it lacks use the standard collection's sound), else the first complete
 * bundled pack, else "standard".
 */
export function defaultSoundCollection(packs: BundledSoundPack[] = BUNDLED_SOUND_PACKS): string {
    const preferred = packs.find(
        (p) =>
            PREFERRED_SOUND_PACKS.includes(p.name.toLowerCase()) &&
            coveredEvents(Object.keys(p.files)).includes("move"),
    );
    if (preferred) return preferred.id;
    const pack = packs.find((p) => isCompleteSoundPack(Object.keys(p.files)));
    return pack ? pack.id : FALLBACK_SOUND_COLLECTION;
}
