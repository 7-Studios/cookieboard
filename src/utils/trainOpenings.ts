import type { Color } from "chessops";

/**
 * Openings of the Train section. `line` is the theory the user must know, in
 * SAN from the starting position; both sides' moves are listed, the user plays
 * the moves of `side` and Stockfish plays the others. After the line the game
 * goes on freely against Stockfish.
 *
 * To add an opening, append an entry here and its name/description keys
 * (`Train.Opening.<id>`, `Train.Opening.<id>.Desc`) to en-US.json.
 */
export type TrainOpening = {
    id: string;
    /** English name, used as fallback when there is no translation. */
    name: string;
    side: Color;
    line: string[];
    /** Short English description, used as fallback. */
    description: string;
};

export const TRAIN_OPENINGS: TrainOpening[] = [
    {
        id: "italian",
        name: "Italian Game",
        side: "white",
        line: ["e4", "e5", "Nf3", "Nc6", "Bc4"],
        description: "The bishop aims at f7 and White builds the centre with c3 and d4.",
    },
    {
        id: "scotch",
        name: "Scotch Game",
        side: "white",
        line: ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Nxd4"],
        description: "White opens the centre at once and takes on d4 with the knight.",
    },
    {
        id: "queens-gambit",
        name: "Queen's Gambit",
        side: "white",
        line: ["d4", "d5", "c4"],
        description: "White offers the c-pawn to pull Black's d-pawn away from the centre.",
    },
    {
        id: "english",
        name: "English Opening",
        side: "white",
        line: ["c4", "e5", "Nc3"],
        description: "White controls d5 from the flank, like a Sicilian with an extra tempo.",
    },
    {
        id: "sicilian",
        name: "Sicilian Defence",
        side: "black",
        line: ["e4", "c5"],
        description: "Black fights for d4 from the side and plays for an unbalanced game.",
    },
    {
        id: "caro-kann",
        name: "Caro-Kann Defence",
        side: "black",
        line: ["e4", "c6", "d4", "d5"],
        description: "A solid defence: c6 prepares d5 without blocking the light bishop.",
    },
    {
        id: "french",
        name: "French Defence",
        side: "black",
        line: ["e4", "e6", "d4", "d5"],
        description: "Black challenges e4 with d5, backed by the e6 pawn.",
    },
    {
        id: "kings-indian",
        name: "King's Indian Defence",
        side: "black",
        line: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7"],
        description: "Black lets White take the centre, castles and strikes back with e5 or c5.",
    },
];

export function findTrainOpening(id: string | null | undefined): TrainOpening | undefined {
    return TRAIN_OPENINGS.find((o) => o.id === id);
}
