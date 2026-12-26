import { expect, test } from "vitest";
import enUS from "@/translation/en-US.json";
import ptBR from "@/translation/pt-BR.json";

const en: Record<string, string> = enUS.translation;
const pt: Record<string, string> = ptBR.translation;
const keys = Object.keys(en);

/** Placeholders and tags, which a translation must keep: {{n}}, <link>. */
const slots = (text: string) => (text.match(/\{\{.*?\}\}|<\/?\w+>/g) ?? []).sort();

test("Brazilian Portuguese translates every English text", () => {
    expect(keys.filter((key) => !pt[key])).toEqual([]);
});

test("Brazilian Portuguese keeps the placeholders of the English text", () => {
    const wrong = keys.filter((key) => slots(pt[key] ?? "").join() !== slots(en[key]).join());
    expect(wrong).toEqual([]);
});
