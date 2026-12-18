import { describe, expect, it } from "vitest";
import { accountOrientation } from "@/utils/accountOrientation";
import type { Session } from "@/utils/session";

const sessions = [{ chessCom: { username: "luk7otemido" }, updatedAt: 0 }] as unknown as Session[];

describe("accountOrientation", () => {
    it("puts the user's pieces at the bottom", () => {
        expect(accountOrientation("Someone", "Luk7otemido", sessions)).toBe("black");
        expect(accountOrientation("luk7otemido", "Someone", sessions)).toBe("white");
    });
    it("leaves other games alone", () => {
        expect(accountOrientation("A", "B", sessions)).toBeNull();
        expect(accountOrientation("A", "B", [])).toBeNull();
    });
});
