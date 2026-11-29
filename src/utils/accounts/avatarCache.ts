/**
 * Pure parts of the avatar cache (tested in src/utils/tests/avatars.test.ts).
 * Usernames are compared case-insensitively.
 */

/** Cached avatars are refreshed after a week (the account owner on every sync). */
export const AVATAR_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AvatarEntry {
    /** File name inside the avatars folder, or null when the player has no avatar. */
    file: string | null;
    /** Avatar URL the file came from (to notice changes). */
    url: string | null;
    fetchedAt: number;
}

export type AvatarIndex = Record<string, AvatarEntry>;

export const avatarKey = (username: string) => username.trim().toLowerCase();

export function isFresh(entry: AvatarEntry | undefined, now: number): boolean {
    return !!entry && now - entry.fetchedAt < AVATAR_TTL_MS;
}

/**
 * Cached players that appear in no remaining game of any account database and are
 * not an account owner: their avatars can be deleted.
 */
export function orphanAvatars(
    index: AvatarIndex,
    playersInGames: Iterable<string>,
    owners: Iterable<string>,
): string[] {
    const keep = new Set([...playersInGames, ...owners].map(avatarKey));
    return Object.keys(index).filter((user) => !keep.has(avatarKey(user)));
}

/** File extension for an avatar URL (chess.com serves .jpeg/.png/.gif). */
export function avatarExtension(url: string): string {
    const m = /\.(jpe?g|png|gif|webp)(?:$|\?)/i.exec(url);
    return m ? m[1].toLowerCase().replace("jpeg", "jpg") : "jpg";
}
