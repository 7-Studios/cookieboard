import { describe, expect, test } from "vitest";
import { CLASSIFICATIONS, normalizeClassification } from "@/utils/classification/types";
import {
    activeClassificationPack,
    CLASSIFICATION_PACKS,
    classificationBoardIconUrl,
    classificationIconUrl,
    groupClassificationPacks,
    isCompleteClassificationPack,
} from "@/utils/packs/classification";

const files = (pack: string, ext: string, names: readonly string[] = CLASSIFICATIONS) =>
    Object.fromEntries(
        names.map((n) => [`/assets/packs/classification/${pack}/${n}.${ext}`, `${pack}/${n}`]),
    );

describe("classification icon packs", () => {
    test("groups files by pack, case-insensitive, SVG over PNG, ignoring unknown names", () => {
        const packs = groupClassificationPacks({
            ...files("cookie", "svg"),
            "/assets/packs/classification/neo/Best.PNG": "neo/best.png",
            "/assets/packs/classification/neo/best.svg": "neo/best.svg",
            "/assets/packs/classification/neo/README.md": "x",
            "/assets/packs/classification/neo/forced.png": "x",
        });
        expect(packs.map((p) => p.name)).toEqual(["cookie", "neo"]);
        expect(packs[1].icons).toEqual({ best: "neo/best.svg" });
        expect(isCompleteClassificationPack(packs[0])).toBe(true);
        expect(isCompleteClassificationPack(packs[1])).toBe(false);
    });

    test("a complete neo pack wins, otherwise the cookie fallback", () => {
        const withNeo = groupClassificationPacks({
            ...files("cookie", "svg"),
            ...files("neo", "png"),
        });
        expect(activeClassificationPack(withNeo)?.name).toBe("neo");

        const partialNeo = groupClassificationPacks({
            ...files("cookie", "svg"),
            ...files("neo", "png", ["best", "blunder"]),
        });
        expect(activeClassificationPack(partialNeo)?.name).toBe("cookie");
    });

    test("the bundled packs cover all ten categories", () => {
        const cookie = CLASSIFICATION_PACKS.find((p) => p.name === "cookie");
        expect(cookie && isCompleteClassificationPack(cookie)).toBe(true);
        for (const c of CLASSIFICATIONS) expect(classificationIconUrl(c)).toBeTruthy();
    });

    test("board badges use SVG at every size, with separate variants where provided", () => {
        for (const category of CLASSIFICATIONS) {
            expect(classificationBoardIconUrl(category)).toMatch(
                /\.svg$|^data:image\/svg\+xml[;,]/,
            );
        }
        expect(classificationBoardIconUrl("best")).not.toBe(classificationIconUrl("best"));
        expect(classificationBoardIconUrl("excellent")).not.toBe(
            classificationIconUrl("excellent"),
        );
        expect(classificationBoardIconUrl("brilliant")).toBe(classificationIconUrl("brilliant"));
    });

    test("exactly chess.com's ten categories, in Game Review order", () => {
        expect(CLASSIFICATIONS).toEqual([
            "brilliant",
            "great",
            "best",
            "excellent",
            "good",
            "book",
            "inaccuracy",
            "mistake",
            "miss",
            "blunder",
        ]);
    });

    test("older reports' forced moves count as best", () => {
        expect(normalizeClassification("forced")).toBe("best");
        expect(normalizeClassification("miss")).toBe("miss");
        expect(normalizeClassification("interesting")).toBeNull();
        expect(normalizeClassification(null)).toBeNull();
    });
});
