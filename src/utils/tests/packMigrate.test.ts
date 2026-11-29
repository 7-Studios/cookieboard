import { expect, test } from "vitest";
import { migratePackIds } from "@/utils/packs/migrate";

function memoryStorage(init: Record<string, string>) {
    const data = new Map(Object.entries(init));
    return {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        data,
    };
}

test("old neo pack ids move to Default (sounds) and Neo (pieces)", () => {
    const s = memoryStorage({
        "sound-collection": JSON.stringify("pack:neo"),
        "piece-set": JSON.stringify("pack:neo"),
    });
    expect(migratePackIds(s).sort()).toEqual(["piece-set", "sound-collection"]);
    expect(s.data.get("sound-collection")).toBe('"pack:Default"');
    expect(s.data.get("piece-set")).toBe('"pack:Neo"');
    // Running again changes nothing.
    expect(migratePackIds(s)).toEqual([]);
});

test("other choices and broken values are left alone", () => {
    const s = memoryStorage({ "sound-collection": '"robot"', "piece-set": "not json" });
    expect(migratePackIds(s)).toEqual([]);
    expect(s.data.get("sound-collection")).toBe('"robot"');
});

test("the bundled Default sound pack is the default; webm files are understood", async () => {
    const { defaultSoundCollection, groupBundledSounds, resolveSoundFile } =
        await import("@/utils/packs/sounds");
    const packs = groupBundledSounds({
        "/assets/packs/sounds/Default/move-self.mp3": "m",
        "/assets/packs/sounds/Default/game-end.webm": "g",
    });
    expect(defaultSoundCollection(packs)).toBe("pack:Default");
    expect(resolveSoundFile(["move-self.mp3", "game-end.webm"], ["game-end", "move"])).toBe(
        "game-end.webm",
    );
});
