import type { GoMode } from "@/bindings";
import type { EngineSettings, LocalEngine } from "./engines";

/** A strength the computer can play at. "max" is the engine without limits. */
export type BotLevel = 400 | 600 | 800 | 1000 | 1200 | 1500 | 1800 | "max";

export const BOT_LEVELS: BotLevel[] = [400, 600, 800, 1000, 1200, 1500, 1800, "max"];

interface BotConfig {
    /** Search limit. Without one the engine manages its clock. */
    go: GoMode;
    settings: EngineSettings;
    /** Share of the moves that are picked at random, like a beginner's slip. */
    mistakeChance: number;
}

const LIGHT: EngineSettings = [
    { name: "Threads", value: 1 },
    { name: "Hash", value: 16 },
];

// Stockfish's own limits stop at about 1320, so the lower levels combine its lowest
// skill with a very short search and a share of random moves. The steps come from
// matches between neighboring levels.
const weak = (depth: number, mistakeChance: number): BotConfig => ({
    go: { t: "Depth", c: depth },
    settings: [...LIGHT, { name: "Skill Level", value: 0 }],
    mistakeChance,
});

const limited = (elo: number, depth: number): BotConfig => ({
    go: { t: "Depth", c: depth },
    settings: [
        ...LIGHT,
        { name: "UCI_LimitStrength", value: true },
        { name: "UCI_Elo", value: elo },
    ],
    mistakeChance: 0,
});

const CONFIGS: Record<Exclude<BotLevel, "max">, BotConfig> = {
    400: weak(1, 0.35),
    600: weak(2, 0.13),
    800: weak(3, 0.07),
    1000: weak(5, 0.02),
    1200: limited(1320, 8),
    1500: limited(1500, 8),
    1800: limited(1800, 10),
};

export function botConfig(level: Exclude<BotLevel, "max">): BotConfig {
    return CONFIGS[level];
}

/** The engine that plays the levels: the chosen one, else Stockfish, else any. */
export function botEngine(engines: LocalEngine[], id: string | null): LocalEngine | null {
    return (
        engines.find((e) => e.id === id) ??
        engines.find((e) => /stockfish/i.test(e.name)) ??
        engines[0] ??
        null
    );
}

export const TIME_PRESETS = [
    { id: "1+0", seconds: 60_000, increment: 0 },
    { id: "3+2", seconds: 180_000, increment: 2_000 },
    { id: "5+0", seconds: 300_000, increment: 0 },
    { id: "10+0", seconds: 600_000, increment: 0 },
    { id: "15+10", seconds: 900_000, increment: 10_000 },
    { id: "30+0", seconds: 1_800_000, increment: 0 },
] as const;

export type TimeChoice = (typeof TIME_PRESETS)[number]["id"] | "none" | "custom";
