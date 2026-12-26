/**
 * "What's new" notes live in the GitHub release body between these markers, so
 * they stay out of the download instructions and can be added after the build
 * (scripts/release-notes.ts copies them from the local CHANGELOG.md).
 */
export const NOTES_START = "<!-- whats-new -->";
export const NOTES_END = "<!-- /whats-new -->";

export function extractNotes(body: string | null | undefined): string | null {
    if (!body) return null;
    const start = body.indexOf(NOTES_START);
    if (start < 0) return null;
    const end = body.indexOf(NOTES_END, start);
    const notes = body.slice(start + NOTES_START.length, end < 0 ? undefined : end).trim();
    return notes || null;
}

/** Puts `notes` between the markers at the top of `body`, replacing any earlier notes. */
export function withNotes(body: string, notes: string) {
    const start = body.indexOf(NOTES_START);
    const end = body.indexOf(NOTES_END);
    const rest =
        start >= 0 && end > start
            ? body.slice(0, start) + body.slice(end + NOTES_END.length)
            : body;
    return `${NOTES_START}\n${notes.trim()}\n${NOTES_END}\n\n${rest.trim()}\n`;
}

/** The `## [version]` section of a changelog, without its heading, or null. */
export function changelogSection(changelog: string, version: string) {
    const lines = changelog.split("\n");
    const start = lines.findIndex((l) => l.trim().startsWith(`## [${version}]`));
    if (start < 0) return null;
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => l.startsWith("## "));
    const text = (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
    return text || null;
}

/** What comes after this line, inside a version's notes, is their Portuguese text. */
export const PORTUGUESE_NOTES = "<!-- pt-BR -->";

/** The notes in the app's language, or in English when they have no translation. */
export function notesFor(notes: string, language: string) {
    const [english, portuguese] = notes.split(PORTUGUESE_NOTES).map((part) => part.trim());
    return (language.startsWith("pt") && portuguese) || english;
}

export type NotesSection = { title: string; items: string[] };

/**
 * Splits notes into their `### Title` groups and bullet items (an item keeps
 * its wrapped lines). Text outside any group goes into a group titled "".
 */
export function notesSections(notes: string): NotesSection[] {
    const sections: NotesSection[] = [];
    let current: NotesSection | null = null;
    for (const line of notes.split(/\r?\n/)) {
        const heading = /^#{2,4}\s+(.+?)\s*$/.exec(line);
        if (heading) {
            current = { title: heading[1], items: [] };
            sections.push(current);
            continue;
        }
        if (!line.trim()) continue;
        if (!current) {
            current = { title: "", items: [] };
            sections.push(current);
        }
        const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
        if (bullet || !current.items.length) current.items.push((bullet?.[1] ?? line).trim());
        else current.items[current.items.length - 1] += " " + line.trim();
    }
    return sections.filter((s) => s.items.length);
}
