import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import type { PlayerProfile } from "@/bindings";
import type { Opponent, Site } from "@/utils/accounts/opponent";
import { DEFAULT_SAMPLE, type SampleSettings } from "@/utils/accounts/sample";
import type { TreeNode } from "@/utils/treeReducer";
import type { OpponentSettings } from "@/components/boards/OpponentForm";
import { activeTabAtom } from "./atoms";

/** The value of the open tab, kept while another tab is shown. */
function perTab<T>(initial: () => T) {
    const family = atomFamily((_tab: string) => atom<T>(initial()) as PrimitiveAtom<T>);
    return atom(
        (get) => get(family(get(activeTabAtom) ?? "")),
        (get, set, value: T | ((previous: T) => T)) =>
            set(family(get(activeTabAtom) ?? ""), value as T),
    );
}

/** Who to play: the computer, the player's own profile or an opponent to prepare for. */
export type PlayKind = "normal" | "profile" | "scout";

export interface PrepState {
    kind: PlayKind;
    site: Site;
    name: string;
    /** The account whose profile is used with `profile`. */
    file: string;
    opponent: Opponent | null;
    sample: SampleSettings;
    /** The color of the profile; the person plays the other one. */
    rivalWhite: boolean;
}

export const prepAtom = perTab<PrepState>(() => ({
    kind: "normal",
    site: "Chess.com",
    name: "",
    file: "",
    opponent: null,
    sample: DEFAULT_SAMPLE,
    rivalWhite: true,
}));

export type TrainingMode = "assisted" | "simulation";
export const trainingModeAtom = atomWithStorage<TrainingMode>("training-mode", "assisted");
/** Grades each move of an assisted game as the review does. */
export const trainingGradesAtom = atomWithStorage("training-grades", false);
/** Shows what the opponent usually plays while they are still thinking. */
export const trainingSpoilersAtom = atomWithStorage("training-spoilers", false);

/** A game against a profile, from its start until another one is set up. */
export interface Training {
    mode: TrainingMode;
    kind: "profile" | "scout";
    player: string;
    site: string;
    rivalWhite: boolean;
    /** The games of the profile, for `positionHistory`. */
    memory: string;
    profile: PlayerProfile;
    /** The training starts after these moves, which cannot be taken back. */
    start: string[];
    players: { white: OpponentSettings; black: OpponentSettings };
    /** The aids are out of sight for now. */
    hidden: boolean;
    hints: number;
    takebacks: number;
    restarts: number;
    /** The explored lines, to go back to after the game. */
    explored: { root: TreeNode; position: number[] } | null;
    /** Positions played with a hint or after a takeback (`positionKey`). */
    helped: string[];
}

export const trainingAtom = perTab<Training | null>(() => null);

/** A move pointed at in the explorer, shown on the board. */
export const explorerPreviewAtom = atom<{ fen: string; uci: string } | null>(null);
