import { convertFileSrc } from "@tauri-apps/api/core";
import { resolveResource } from "@tauri-apps/api/path";
import { platform } from "@tauri-apps/plugin-os";
import { getDefaultStore } from "jotai";
import { commands } from "@/bindings/generated";
import { soundCollectionAtom, soundVolumeAtom } from "@/state/atoms";
import {
    BUNDLED_SOUND_PACKS,
    FALLBACK_SOUND_COLLECTION,
    fallbackChain,
    LEGACY_SOUND_COLLECTIONS,
    moveSoundEvents,
    resolveSoundFile,
    type SoundEvent,
} from "./packs/sounds";
import { listUserPacks, type UserPack, userPackFileUrl } from "./packs/user";

// Fast premoves overlap many sounds. A player still sounding is only cut off once all are busy.
const MAX_PLAYERS = 16;
const audioPool: HTMLAudioElement[] = [];
let poolIndex = 0;

function nextPlayer(): HTMLAudioElement {
    const idle = audioPool.find((player) => player.paused || player.ended);
    if (idle) return idle;
    if (audioPool.length < MAX_PLAYERS) {
        const player = new Audio();
        audioPool.push(player);
        return player;
    }
    poolIndex = (poolIndex + 1) % MAX_PLAYERS;
    return audioPool[poolIndex];
}

let soundServerPort: number | null = null;
const urlCache = new Map<string, string>();
let userPacks: Promise<UserPack[]> | null = null;

function isLinux(): boolean {
    try {
        return platform() === "linux";
    } catch {
        return false;
    }
}

let lastTime = 0;

async function getSoundServerPort(): Promise<number> {
    if (soundServerPort !== null) {
        return soundServerPort;
    }
    const result = await commands.getSoundServerPort();
    if (result.status === "ok") {
        soundServerPort = result.data;
        return soundServerPort;
    }
    throw new Error("Failed to get sound server port");
}

/** Forget cached user packs (after the user adds files to the sounds folder). */
export function reloadUserSoundPacks() {
    userPacks = null;
    urlCache.clear();
}

export function getUserSoundPacks(): Promise<UserPack[]> {
    if (!userPacks) {
        userPacks = listUserPacks("sounds").catch(() => []);
    }
    return userPacks;
}

async function legacyUrl(collection: string, file: string): Promise<string> {
    if (isLinux()) {
        const port = await getSoundServerPort();
        return `http://127.0.0.1:${port}/${collection}/${file}`;
    }
    return convertFileSrc(await resolveResource(`sound/${collection}/${file}`));
}

/** URL of the sound for the first event of `chain` that this one collection provides. */
async function urlInCollection(collection: string, chain: SoundEvent[]): Promise<string | null> {
    if (collection.startsWith("pack:")) {
        const pack = BUNDLED_SOUND_PACKS.find((p) => p.id === collection);
        const file = pack ? resolveSoundFile(Object.keys(pack.files), chain) : null;
        return pack && file ? pack.files[file] : null;
    }
    if (collection.startsWith("user:")) {
        const pack = (await getUserSoundPacks()).find((p) => p.id === collection);
        const file = pack ? resolveSoundFile(pack.files, chain) : null;
        return pack && file ? await userPackFileUrl("sounds", pack.name, file) : null;
    }
    const legacy = LEGACY_SOUND_COLLECTIONS[collection];
    const file = legacy ? resolveSoundFile(legacy.files, chain) : null;
    return legacy && file ? await legacyUrl(collection, file) : null;
}

/**
 * URL of the sound for the first event of `chain` that is available. Event by
 * event, the collection's own sound wins; when it lacks one (a pack with only
 * some files), the standard collection's sound for that same event is used
 * before moving on to the next, more generic event.
 */
export async function resolveSoundUrl(
    collection: string,
    chain: SoundEvent[],
): Promise<string | null> {
    const cacheKey = `${collection}|${chain.join(",")}`;
    const cached = urlCache.get(cacheKey);
    if (cached) return cached;

    let url: string | null = null;
    for (const event of chain) {
        url = await urlInCollection(collection, [event]);
        if (!url && collection !== FALLBACK_SOUND_COLLECTION) {
            url = await urlInCollection(FALLBACK_SOUND_COLLECTION, [event]);
        }
        if (url) break;
    }
    if (url) urlCache.set(cacheKey, url);
    return url;
}

function playUrl(url: string, volume: number) {
    const player = nextPlayer();
    player.src = url;
    player.volume = volume;
    player.play().catch((e) => console.error("Audio playback error:", e));
}

type PlayOptions = { collection?: string; force?: boolean };

/** Plays the first available sound of `chain` with the current collection and volume. */
export function playSoundChain(chain: SoundEvent[], opts: PlayOptions = {}) {
    // Browsing moves quickly plays at most 1 sound every 75ms
    const now = Date.now();
    if (!opts.force && now - lastTime < 75) {
        return;
    }
    lastTime = now;

    const store = getDefaultStore();
    const collection = opts.collection ?? store.get(soundCollectionAtom);
    const volume = store.get(soundVolumeAtom);

    resolveSoundUrl(collection, chain)
        .then((url) => {
            if (url) playUrl(url, volume);
        })
        .catch(() => {
            // fails if Tauri APIs are unavailable (e.g., in tests)
        });
}

/**
 * Plays one event, falling back like a move does. With `exact`, nothing plays when the
 * pack lacks the event (an illegal-move or premove cue should not sound like a move).
 */
export function playSoundEvent(event: SoundEvent, opts: PlayOptions & { exact?: boolean } = {}) {
    playSoundChain(opts.exact ? [event] : fallbackChain([event]), opts);
}

/**
 * Sound for a move in SAN. Each move plays one sound, its most important: game end, check,
 * promotion, capture, castling or a plain move. `live` moves (played on the board, not
 * browsed) always sound: a premove answers within milliseconds, and like chess.com one
 * player's move never silences the other's.
 */
export function playMoveSound(
    san: string,
    opts: { gameOver?: boolean; opponent?: boolean; live?: boolean } = {},
) {
    const events = moveSoundEvents(san, opts);
    playSoundChain(events, { force: opts.live || events[0] === "game-end" });
}

/** Kept for older call sites. */
export function playSound(capture: boolean, check: boolean) {
    const events: SoundEvent[] = [];
    if (check) events.push("check");
    if (capture) events.push("capture");
    playSoundChain(fallbackChain(events));
}
