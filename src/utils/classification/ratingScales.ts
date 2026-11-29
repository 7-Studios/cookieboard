/**
 * Rating pools. The likelihood Game Rating is fitted on the Lichess blitz scale;
 * PGN ratings from other pools are converted to it for the prior, and the result
 * is converted back so it reads on the player's own scale.
 *
 * Conversion tables: ChessGoals rating comparison (chessgoals.com/rating-comparison,
 * updated July 2026, ~20,000 players, about ±70-115 per pair). Outside a table the
 * end segments are extended linearly.
 */

export type RatingPool = "lichess-blitz" | "lichess-rapid" | "chesscom-blitz" | "chesscom-rapid";

type Table = readonly (readonly [number, number])[];

/** [Lichess rapid, Lichess blitz]. */
const LICHESS_RAPID_TO_BLITZ: Table = [
    [1290, 1090],
    [1360, 1160],
    [1425, 1225],
    [1490, 1290],
    [1555, 1360],
    [1615, 1425],
    [1680, 1490],
    [1740, 1555],
    [1795, 1620],
    [1850, 1685],
    [1905, 1755],
    [1960, 1820],
    [2015, 1885],
    [2065, 1950],
    [2165, 2080],
    [2260, 2210],
];
/** [chess.com blitz, Lichess blitz]. */
const CHESSCOM_BLITZ_TO_LICHESS_BLITZ: Table = [
    [500, 1090],
    [600, 1160],
    [700, 1225],
    [800, 1290],
    [900, 1360],
    [1000, 1425],
    [1100, 1490],
    [1200, 1555],
    [1300, 1620],
    [1400, 1685],
    [1500, 1755],
    [1600, 1820],
    [1700, 1885],
    [1800, 1950],
    [2000, 2080],
    [2200, 2210],
];
/** [chess.com rapid, chess.com blitz]. */
const CHESSCOM_RAPID_TO_BLITZ: Table = [
    [815, 500],
    [905, 600],
    [995, 700],
    [1085, 800],
    [1170, 900],
    [1255, 1000],
    [1340, 1100],
    [1420, 1200],
    [1500, 1300],
    [1580, 1400],
    [1655, 1500],
    [1730, 1600],
    [1800, 1700],
    [1870, 1800],
    [1995, 2000],
    [2110, 2200],
];

function interpolate(table: Table, x: number, from: 0 | 1): number {
    const to = from === 0 ? 1 : 0;
    const n = table.length;
    let i = 1;
    while (i < n - 1 && x > table[i][from]) i++;
    const [a, b] = [table[i - 1], table[i]];
    return a[to] + ((x - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
}

/** A pool rating on the Lichess blitz scale (the model's). */
export function toModelScale(rating: number, pool: RatingPool): number {
    switch (pool) {
        case "lichess-blitz":
            return rating;
        case "lichess-rapid":
            return interpolate(LICHESS_RAPID_TO_BLITZ, rating, 0);
        case "chesscom-blitz":
            return interpolate(CHESSCOM_BLITZ_TO_LICHESS_BLITZ, rating, 0);
        case "chesscom-rapid":
            return toModelScale(interpolate(CHESSCOM_RAPID_TO_BLITZ, rating, 0), "chesscom-blitz");
    }
}

/** A Lichess blitz rating on another pool's scale. */
export function fromModelScale(rating: number, pool: RatingPool): number {
    switch (pool) {
        case "lichess-blitz":
            return rating;
        case "lichess-rapid":
            return interpolate(LICHESS_RAPID_TO_BLITZ, rating, 1);
        case "chesscom-blitz":
            return interpolate(CHESSCOM_BLITZ_TO_LICHESS_BLITZ, rating, 1);
        case "chesscom-rapid":
            return interpolate(
                CHESSCOM_RAPID_TO_BLITZ,
                fromModelScale(rating, "chesscom-blitz"),
                1,
            );
    }
}

/**
 * The pool of a game from its Site and TimeControl headers (Lichess speed rule:
 * base + 40 x increment; under 8 minutes is blitz, bullet included). Games from
 * neither site are read on the Lichess scale.
 */
export function ratingPool(
    site: string | null | undefined,
    timeControl: string | null | undefined,
): RatingPool {
    const [base, inc = 0] = (timeControl ?? "").split("+").map(Number);
    const rapid = Number.isFinite(base) && base > 0 && base + 40 * (inc || 0) >= 480;
    const chessCom = /chess\.com/i.test(site ?? "");
    if (chessCom) return rapid ? "chesscom-rapid" : "chesscom-blitz";
    return rapid ? "lichess-rapid" : "lichess-blitz";
}
