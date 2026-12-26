import { expect, test, vi } from "vitest";
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn<() => void>() }));
import {
    changelogSection,
    extractNotes,
    notesFor,
    notesSections,
    withNotes,
} from "@/utils/releaseNotes";
import { notesOnLaunch, PENDING_KEY, SEEN_KEY } from "@/utils/whatsNew";

const storage = (entries: Record<string, string> = {}) => {
    const map = new Map(Object.entries(entries));
    return {
        map,
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => void map.set(k, v),
        removeItem: (k: string) => void map.delete(k),
    };
};

test("notes go between markers at the top and can be replaced", () => {
    const body = "Download the installer below.";
    const once = withNotes(body, "- New thing");
    expect(extractNotes(once)).toBe("- New thing");
    const twice = withNotes(once, "- Newer thing");
    expect(extractNotes(twice)).toBe("- Newer thing");
    expect(twice.match(/<!-- whats-new -->/g)).toHaveLength(1);
    expect(twice.trim().endsWith(body)).toBe(true);
    expect(extractNotes(body)).toBeNull();
});

test("notes are shown in Portuguese when they have that part", () => {
    const notes = extractNotes(withNotes("", "- New thing\n\n<!-- pt-BR -->\n\n- Coisa nova"))!;
    expect(notesFor(notes, "pt-BR")).toBe("- Coisa nova");
    expect(notesFor(notes, "en-US")).toBe("- New thing");
    expect(notesFor("- Only English", "pt-BR")).toBe("- Only English");
});

test("reads one version's section from the changelog", () => {
    const log =
        "# Log\n\n## [1.0.7]\n\n- Later\n\n## [1.0.6]\n\n### Added\n\n- Thing\n\n## [1.0.5]\n- Old";
    expect(changelogSection(log, "1.0.6")).toBe("### Added\n\n- Thing");
    expect(changelogSection(log, "2.0.0")).toBeNull();
});

test("shows the notes after updating from a version without this window", async () => {
    const load = async () => "### Added\n\n- Something new";
    const earlier = storage({ sessions: "[]" });
    expect(await notesOnLaunch("1.1.1", earlier, load)).toContain("Something new");
    expect(earlier.map.get(SEEN_KEY)).toBeUndefined();
});

test("shows the notes once after an update, never on a fresh install", async () => {
    const load = vi.fn(async () => "- From GitHub");
    const fresh = storage();
    expect(await notesOnLaunch("1.0.6", fresh, load)).toBeNull();
    expect(fresh.map.get(SEEN_KEY)).toBe("1.0.6");

    const updated = storage({ [SEEN_KEY]: "1.0.5" });
    expect(await notesOnLaunch("1.0.6", updated, load)).toBe("- From GitHub");
    // Seen only once the window is closed.
    expect(updated.map.get(SEEN_KEY)).toBe("1.0.5");

    const pending = storage({
        [SEEN_KEY]: "1.0.5",
        [PENDING_KEY]: JSON.stringify({ version: "1.0.6", body: withNotes("", "- Saved") }),
    });
    expect(await notesOnLaunch("1.0.6", pending, load)).toBe("- Saved");
    expect(pending.map.has(PENDING_KEY)).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);
});

test("offline retries on the next launch; a release without notes is skipped", async () => {
    const offline = storage({ [SEEN_KEY]: "1.0.5" });
    expect(await notesOnLaunch("1.0.6", offline, async () => null)).toBeNull();
    expect(offline.map.get(SEEN_KEY)).toBe("1.0.5");
    const missing = storage({ [SEEN_KEY]: "1.0.5" });
    expect(await notesOnLaunch("1.0.6", missing, async () => "missing")).toBeNull();
    expect(missing.map.get(SEEN_KEY)).toBe("1.0.6");
});

test("splits notes into titled groups of items", () => {
    expect(
        notesSections(
            "Intro\n\n### Added\n\n- **One** thing\n  that wraps\n- Two\n\n### Removed\n\n* Old",
        ),
    ).toEqual([
        { title: "", items: ["Intro"] },
        { title: "Added", items: ["**One** thing that wraps", "Two"] },
        { title: "Removed", items: ["Old"] },
    ]);
});
