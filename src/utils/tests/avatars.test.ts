import { describe, expect, test } from "vitest";
import {
    AVATAR_TTL_MS,
    avatarExtension,
    type AvatarIndex,
    isFresh,
    orphanAvatars,
} from "@/utils/accounts/avatarCache";

const entry = (fetchedAt = 0) => ({ file: "x.jpg", url: "u", fetchedAt });

describe("avatar cache", () => {
    test("orphans are cached players in no remaining game, never an owner", () => {
        const index: AvatarIndex = {
            luk7otemido: entry(),
            sanchai1233: entry(),
            oldopponent: entry(),
            gone: { file: null, url: null, fetchedAt: 0 },
        };
        const players = ["Luk7otemido", "SANCHAI1233", "someone-not-cached"];
        expect(orphanAvatars(index, players, ["luk7otemido"]).sort()).toEqual([
            "gone",
            "oldopponent",
        ]);
    });

    test("the owner is kept even without games", () => {
        expect(orphanAvatars({ luk7otemido: entry() }, [], ["Luk7otemido"])).toEqual([]);
    });

    test("nothing cached, nothing to delete", () => {
        expect(orphanAvatars({}, ["a"], ["b"])).toEqual([]);
    });

    test("TTL of a week", () => {
        const now = 10 * AVATAR_TTL_MS;
        expect(isFresh(entry(now - 1000), now)).toBe(true);
        expect(isFresh(entry(now - AVATAR_TTL_MS - 1), now)).toBe(false);
        expect(isFresh(undefined, now)).toBe(false);
    });

    test("file extensions", () => {
        expect(
            avatarExtension("https://images.chesscomfiles.com/uploads/v1/user/1.abc.200x200o.jpeg"),
        ).toBe("jpg");
        expect(avatarExtension("https://x/y.png?v=2")).toBe("png");
        expect(avatarExtension("https://x/y")).toBe("jpg");
    });
});
