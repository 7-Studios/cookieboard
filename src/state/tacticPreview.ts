import { atom } from "jotai";
import type { ClassifiedMove } from "@/utils/classification/types";
import type { Tactic } from "@/utils/reports/tactics";

// Transient and scoped by the exact report move, including across open tabs.
export const tacticPreviewAtom = atom<{ move: ClassifiedMove; tactic: Tactic } | null>(null);
