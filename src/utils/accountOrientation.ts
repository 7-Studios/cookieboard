import type { Session } from "./session";

/** Lower-case names of the user's linked accounts (chess.com, Lichess, player name). */
export function accountNames(sessions: Session[]): Set<string> {
    const names = new Set<string>();
    for (const s of sessions) {
        for (const name of [s.chessCom?.username, s.lichess?.username, s.player]) {
            if (name?.trim()) names.add(name.trim().toLowerCase());
        }
    }
    return names;
}

function storedSessions(): Session[] {
    try {
        const raw = localStorage.getItem("sessions");
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

/**
 * The side the user played in a game, so the board opens with their pieces at the
 * bottom: "black" when only Black is one of their accounts, "white" when only White
 * is, otherwise null (not their game, or both sides are theirs).
 */
export function accountOrientation(
    white: string | null | undefined,
    black: string | null | undefined,
    sessions: Session[] = storedSessions(),
): "white" | "black" | null {
    const names = accountNames(sessions);
    if (names.size === 0) return null;
    const isMine = (name: string | null | undefined) =>
        !!name && names.has(name.trim().toLowerCase());
    const whiteMine = isMine(white);
    const blackMine = isMine(black);
    if (whiteMine === blackMine) return null;
    return blackMine ? "black" : "white";
}
