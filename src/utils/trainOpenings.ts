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
    /**
     * Plies of \`line\` played automatically, quickly, at the start of a session:
     * up to and including the user's move that defines the opening (1.e4 e5
     * 2.Nf3 Nc6 3.d4 for the Scotch). The session starts from that position.
     */
    prelude: number;
    /** Short English description, used as fallback. */
    description: string;
    /**
     * Named lines that go deeper than `line`, each starting with it. The user
     * trains one of them, or a random one each session.
     */
    variations: TrainVariation[];
};

/** A named continuation of an opening; `line` is the whole line from move 1. */
export type TrainVariation = {
    id: string;
    name: string;
    line: string[];
    description: string;
};

/** Pick for the variation: one of the opening's ids, or a new random one each session. */
export const RANDOM_VARIATION = "random";
/** The original mode: only the opening's own \`line\`, then free play by level. */
export const BASE_VARIATION = "base";

export const TRAIN_OPENINGS: TrainOpening[] = [
    {
        id: "italian",
        name: "Italian Game",
        side: "white",
        line: ["e4", "e5", "Nf3", "Nc6", "Bc4"],
        prelude: 5,
        description: "The bishop aims at f7 and White builds the centre with c3 and d4.",
        variations: [
            {
                id: "giuoco-piano",
                name: "Giuoco Piano",
                line: [
                    "e4",
                    "e5",
                    "Nf3",
                    "Nc6",
                    "Bc4",
                    "Bc5",
                    "c3",
                    "Nf6",
                    "d4",
                    "exd4",
                    "cxd4",
                    "Bb4+",
                ],
                description: "White builds the big centre with c3 and d4.",
            },
            {
                id: "pianissimo",
                name: "Giuoco Pianissimo",
                line: [
                    "e4",
                    "e5",
                    "Nf3",
                    "Nc6",
                    "Bc4",
                    "Bc5",
                    "c3",
                    "Nf6",
                    "d3",
                    "d6",
                    "O-O",
                    "a6",
                ],
                description: "A slow build-up with d3, castling and manoeuvres.",
            },
            {
                id: "two-knights",
                name: "Two Knights Defence",
                line: [
                    "e4",
                    "e5",
                    "Nf3",
                    "Nc6",
                    "Bc4",
                    "Nf6",
                    "Ng5",
                    "d5",
                    "exd5",
                    "Na5",
                    "Bb5+",
                    "c6",
                ],
                description: "White attacks f7 at once; Black gives a pawn for activity.",
            },
            {
                id: "evans",
                name: "Evans Gambit",
                line: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "b4", "Bxb4", "c3", "Ba5", "d4"],
                description: "White gives the b-pawn for a fast centre and attack.",
            },
        ],
    },
    {
        id: "scotch",
        name: "Scotch Game",
        side: "white",
        line: ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Nxd4"],
        prelude: 5,
        description: "White opens the centre at once and takes on d4 with the knight.",
        variations: [
            {
                id: "classical",
                name: "Classical Variation",
                line: [
                    "e4",
                    "e5",
                    "Nf3",
                    "Nc6",
                    "d4",
                    "exd4",
                    "Nxd4",
                    "Bc5",
                    "Be3",
                    "Qf6",
                    "c3",
                    "Nge7",
                    "Bc4",
                ],
                description: "Black hits d4 with Bc5 and Qf6.",
            },
            {
                id: "schmidt",
                name: "Schmidt Variation",
                line: [
                    "e4",
                    "e5",
                    "Nf3",
                    "Nc6",
                    "d4",
                    "exd4",
                    "Nxd4",
                    "Nf6",
                    "Nxc6",
                    "bxc6",
                    "e5",
                    "Qe7",
                    "Qe2",
                    "Nd5",
                    "c4",
                ],
                description: "White trades on c6 and pushes e5.",
            },
            {
                id: "steinitz",
                name: "Steinitz Variation",
                line: ["e4", "e5", "Nf3", "Nc6", "d4", "exd4", "Nxd4", "Qh4", "Nc3", "Bb4", "Be2"],
                description: "Black's queen attacks e4 early.",
            },
            {
                id: "potter",
                name: "Potter Variation",
                line: [
                    "e4",
                    "e5",
                    "Nf3",
                    "Nc6",
                    "d4",
                    "exd4",
                    "Nxd4",
                    "Bc5",
                    "Nb3",
                    "Bb6",
                    "a4",
                    "a6",
                    "Nc3",
                    "Nf6",
                ],
                description: "White kicks the bishop with Nb3 instead of defending d4.",
            },
        ],
    },
    {
        id: "queens-gambit",
        name: "Queen's Gambit",
        side: "white",
        line: ["d4", "d5", "c4"],
        prelude: 3,
        description: "White offers the c-pawn to pull Black's d-pawn away from the centre.",
        variations: [
            {
                id: "declined",
                name: "Queen's Gambit Declined",
                line: [
                    "d4",
                    "d5",
                    "c4",
                    "e6",
                    "Nc3",
                    "Nf6",
                    "Bg5",
                    "Be7",
                    "e3",
                    "O-O",
                    "Nf3",
                    "h6",
                    "Bh4",
                ],
                description: "Black keeps d5 solid with e6.",
            },
            {
                id: "accepted",
                name: "Queen's Gambit Accepted",
                line: [
                    "d4",
                    "d5",
                    "c4",
                    "dxc4",
                    "Nf3",
                    "Nf6",
                    "e3",
                    "e6",
                    "Bxc4",
                    "c5",
                    "O-O",
                    "a6",
                ],
                description: "Black takes the pawn; White wins it back with Bxc4.",
            },
            {
                id: "slav",
                name: "Slav Defence",
                line: [
                    "d4",
                    "d5",
                    "c4",
                    "c6",
                    "Nf3",
                    "Nf6",
                    "Nc3",
                    "dxc4",
                    "a4",
                    "Bf5",
                    "e3",
                    "e6",
                    "Bxc4",
                ],
                description: "Black supports d5 with c6, keeping the light bishop free.",
            },
            {
                id: "exchange",
                name: "Exchange Variation",
                line: [
                    "d4",
                    "d5",
                    "c4",
                    "e6",
                    "Nc3",
                    "Nf6",
                    "cxd5",
                    "exd5",
                    "Bg5",
                    "c6",
                    "e3",
                    "Be7",
                    "Bd3",
                ],
                description: "White trades on d5 and plays the minority attack.",
            },
        ],
    },
    {
        id: "english",
        name: "English Opening",
        side: "white",
        line: ["c4", "e5", "Nc3"],
        prelude: 1,
        description: "White controls d5 from the flank, like a Sicilian with an extra tempo.",
        variations: [
            {
                id: "four-knights",
                name: "Four Knights",
                line: [
                    "c4",
                    "e5",
                    "Nc3",
                    "Nf6",
                    "Nf3",
                    "Nc6",
                    "g3",
                    "d5",
                    "cxd5",
                    "Nxd5",
                    "Bg2",
                    "Nb6",
                    "O-O",
                    "Be7",
                ],
                description: "A reversed Sicilian with all four knights out.",
            },
            {
                id: "closed",
                name: "Closed English",
                line: ["c4", "e5", "Nc3", "Nc6", "g3", "g6", "Bg2", "Bg7", "d3", "d6", "e4"],
                description: "Both sides fianchetto; White plays on the queenside.",
            },
            {
                id: "kramnik-shirov",
                name: "Kramnik-Shirov Counterattack",
                line: ["c4", "e5", "Nc3", "Bb4", "g3", "Bxc3", "bxc3", "d6", "Bg2", "f5"],
                description: "Black gives the bishop pair to damage White's pawns.",
            },
        ],
    },
    {
        id: "sicilian",
        name: "Sicilian Defence",
        side: "black",
        line: ["e4", "c5"],
        prelude: 2,
        description: "Black fights for d4 from the side and plays for an unbalanced game.",
        variations: [
            {
                id: "najdorf",
                name: "Najdorf",
                line: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6"],
                description: "The flexible a6 keeps White's pieces off b5.",
            },
            {
                id: "dragon",
                name: "Dragon",
                line: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "g6"],
                description: "Black fianchettoes the bishop on the long diagonal.",
            },
            {
                id: "classical",
                name: "Classical",
                line: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "Nc6"],
                description: "Both knights out, flexible and solid.",
            },
            {
                id: "alapin",
                name: "Alapin (2.c3)",
                line: ["e4", "c5", "c3", "Nf6", "e5", "Nd5", "d4", "cxd4", "Nf3", "Nc6"],
                description: "Against c3, Black hits e4 with the knight.",
            },
        ],
    },
    {
        id: "caro-kann",
        name: "Caro-Kann Defence",
        side: "black",
        line: ["e4", "c6", "d4", "d5"],
        prelude: 2,
        description: "A solid defence: c6 prepares d5 without blocking the light bishop.",
        variations: [
            {
                id: "advance",
                name: "Advance Variation",
                line: ["e4", "c6", "d4", "d5", "e5", "Bf5", "Nf3", "e6", "Be2", "c5"],
                description: "White gains space; Black develops the bishop then hits with c5.",
            },
            {
                id: "classical",
                name: "Classical Variation",
                line: [
                    "e4",
                    "c6",
                    "d4",
                    "d5",
                    "Nc3",
                    "dxe4",
                    "Nxe4",
                    "Bf5",
                    "Ng3",
                    "Bg6",
                    "h4",
                    "h6",
                    "Nf3",
                    "Nd7",
                ],
                description: "Black's bishop comes out to f5 before e6.",
            },
            {
                id: "exchange",
                name: "Exchange Variation",
                line: [
                    "e4",
                    "c6",
                    "d4",
                    "d5",
                    "exd5",
                    "cxd5",
                    "Bd3",
                    "Nc6",
                    "c3",
                    "Nf6",
                    "Bf4",
                    "Bg4",
                ],
                description: "A symmetric structure; Black develops the light bishop first.",
            },
            {
                id: "panov",
                name: "Panov Attack",
                line: [
                    "e4",
                    "c6",
                    "d4",
                    "d5",
                    "exd5",
                    "cxd5",
                    "c4",
                    "Nf6",
                    "Nc3",
                    "e6",
                    "Nf3",
                    "Be7",
                ],
                description: "White gets an isolated d-pawn and active pieces.",
            },
        ],
    },
    {
        id: "french",
        name: "French Defence",
        side: "black",
        line: ["e4", "e6", "d4", "d5"],
        prelude: 2,
        description: "Black challenges e4 with d5, backed by the e6 pawn.",
        variations: [
            {
                id: "advance",
                name: "Advance Variation",
                line: ["e4", "e6", "d4", "d5", "e5", "c5", "c3", "Nc6", "Nf3", "Qb6"],
                description: "Black attacks White's pawn chain at d4.",
            },
            {
                id: "winawer",
                name: "Winawer",
                line: [
                    "e4",
                    "e6",
                    "d4",
                    "d5",
                    "Nc3",
                    "Bb4",
                    "e5",
                    "c5",
                    "a3",
                    "Bxc3+",
                    "bxc3",
                    "Ne7",
                ],
                description: "Black pins the knight and doubles White's pawns.",
            },
            {
                id: "tarrasch",
                name: "Tarrasch",
                line: [
                    "e4",
                    "e6",
                    "d4",
                    "d5",
                    "Nd2",
                    "c5",
                    "exd5",
                    "Qxd5",
                    "Ngf3",
                    "cxd4",
                    "Bc4",
                    "Qd6",
                ],
                description: "Nd2 avoids the pin; Black plays c5 at once.",
            },
            {
                id: "exchange",
                name: "Exchange Variation",
                line: [
                    "e4",
                    "e6",
                    "d4",
                    "d5",
                    "exd5",
                    "exd5",
                    "Nf3",
                    "Nf6",
                    "Bd3",
                    "Bd6",
                    "O-O",
                    "O-O",
                ],
                description: "A symmetric, open position.",
            },
        ],
    },
    {
        id: "kings-indian",
        name: "King's Indian Defence",
        side: "black",
        line: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7"],
        prelude: 4,
        description: "Black lets White take the centre, castles and strikes back with e5 or c5.",
        variations: [
            {
                id: "classical",
                name: "Classical",
                line: [
                    "d4",
                    "Nf6",
                    "c4",
                    "g6",
                    "Nc3",
                    "Bg7",
                    "e4",
                    "d6",
                    "Nf3",
                    "O-O",
                    "Be2",
                    "e5",
                    "O-O",
                    "Nc6",
                    "d5",
                    "Ne7",
                ],
                description: "Black closes the centre and attacks on the kingside.",
            },
            {
                id: "samisch",
                name: "Sämisch",
                line: [
                    "d4",
                    "Nf6",
                    "c4",
                    "g6",
                    "Nc3",
                    "Bg7",
                    "e4",
                    "d6",
                    "f3",
                    "O-O",
                    "Be3",
                    "e5",
                    "d5",
                    "c6",
                ],
                description: "White protects e4 with f3 and can storm with g4.",
            },
            {
                id: "four-pawns",
                name: "Four Pawns Attack",
                line: [
                    "d4",
                    "Nf6",
                    "c4",
                    "g6",
                    "Nc3",
                    "Bg7",
                    "e4",
                    "d6",
                    "f4",
                    "O-O",
                    "Nf3",
                    "c5",
                    "d5",
                    "e6",
                ],
                description: "White grabs space; Black strikes back with c5 and e6.",
            },
            {
                id: "fianchetto",
                name: "Fianchetto Variation",
                line: [
                    "d4",
                    "Nf6",
                    "c4",
                    "g6",
                    "Nc3",
                    "Bg7",
                    "Nf3",
                    "O-O",
                    "g3",
                    "d6",
                    "Bg2",
                    "Nbd7",
                    "O-O",
                    "e5",
                    "e4",
                ],
                description: "White fianchettoes too and keeps the centre solid.",
            },
        ],
    },
];

export function findTrainOpening(id: string | null | undefined): TrainOpening | undefined {
    return TRAIN_OPENINGS.find((o) => o.id === id);
}

export function findTrainVariation(
    opening: TrainOpening,
    id: string | null | undefined,
): TrainVariation | undefined {
    return opening.variations.find((v) => v.id === id);
}

/**
 * The variation for a session: the one asked for, a random one (never \`avoid\`
 * when possible), or undefined for the original mode (BASE_VARIATION).
 */
export function pickTrainVariation(
    opening: TrainOpening,
    choice: string | null | undefined,
    avoid?: string,
    random: () => number = Math.random,
): TrainVariation | undefined {
    if (choice === BASE_VARIATION || opening.variations.length === 0) return undefined;
    const fixed = findTrainVariation(opening, choice);
    if (fixed) return fixed;
    const pool =
        opening.variations.length > 1
            ? opening.variations.filter((v) => v.id !== avoid)
            : opening.variations;
    return pool[Math.floor(random() * pool.length)] ?? pool[0];
}
