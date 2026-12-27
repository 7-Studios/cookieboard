import { castlingSide, Chess } from "chessops/chess";
import { parseUci } from "chessops";
import { INITIAL_FEN } from "chessops/fen";
import { CLASSIFICATIONS } from "@/utils/classification/types";
import type { Accuracy } from "./accuracy";
import type { Game } from "./stats";
import { lowClock } from "./weaknesses";

export const traits = [
    "attack",
    "development",
    "castle",
    "tactics",
    "defense",
    "clock",
    "endgame",
    "conversion",
    "recovery",
] as const;
export type Trait = (typeof traits)[number];
type Entry = { sum: number; n: number };
export type Readings = Record<Trait, Entry>;
const empty = () => Object.fromEntries(traits.map((k) => [k, { sum: 0, n: 0 }])) as Readings;
export const percent = ({ sum, n }: Entry) => (n ? Math.round((sum / n) * 100) : null);
type Signals = {
    moves: number;
    developed: number;
    castle: boolean;
    attack: boolean;
    forcing: number[];
};
const signals = (): Signals => ({
    moves: 0,
    developed: 0,
    castle: false,
    attack: false,
    forcing: [],
});

// Decode each main line once for both players. The same line can occur in multiple accounts.
export function readLine(line: string) {
    const [fen, moves] = line.split("\n");
    if (fen !== INITIAL_FEN || !moves) return null;
    const pos = Chess.default();
    const players = { white: signals(), black: signals() };
    for (const token of moves.trim().split(/\s+/)) {
        const m = parseUci(token);
        if (!m || !("from" in m) || !pos.isLegal(m)) return null;
        const side = pos.turn;
        const s = players[side];
        const castle = !!castlingSide(pos, m);
        const role = pos.board.getRole(m.from);
        const capture =
            !castle && (pos.board.occupied.has(m.to) || (role === "pawn" && m.to === pos.epSquare));
        s.moves++;
        if (s.moves <= 12 && castle) s.castle = true;
        pos.play(m);
        if (pos.isCheck() && s.moves <= 15) s.attack = true;
        if (capture || pos.isCheck()) s.forcing.push(s.moves - 1);
        if (s.moves === 10) {
            const home = side === "white" ? 0 : 56;
            s.developed = [...pos.board[side]].filter(
                (sq) =>
                    (pos.board.knight.has(sq) || pos.board.bishop.has(sq)) &&
                    Math.floor(sq / 8) !== home / 8,
            ).length;
        }
    }
    return players;
}
export type Lines = Map<string, ReturnType<typeof readLine>>;
const error = (grade: string) => ["mistake", "miss", "blunder"].includes(grade);

export function dna(games: Game[], scores: Map<string, Accuracy>, lines: Lines) {
    const out = empty();
    const add = (key: Trait, v: boolean | number) => {
        out[key].sum += Number(v);
        out[key].n++;
    };
    let reports = 0;
    for (const g of games) {
        const key = g.report_hash;
        const side = g.is_player_white ? "white" : "black";
        const s = key ? lines.get(key)?.[side] : null;
        if (s) {
            if (s.moves >= 15) add("attack", s.attack);
            if (s.moves >= 10) add("development", s.developed >= 3);
            if (s.moves >= 12) add("castle", s.castle);
        }
        const low = lowClock(g.time_control);
        const clocks = g.clocks.slice(0, 20);
        if (low !== null && clocks.length === 20 && clocks.every((v) => v != null))
            add(
                "clock",
                clocks.every((v) => v! > low),
            );
        const patterns = key ? scores.get(key)?.patterns : null;
        if (!patterns) continue;
        reports++;
        const p = patterns[side];
        if (p.hadWinningPosition) add("conversion", g.result === "Won");
        if (p.hadLosingPosition) add("defense", g.result !== "Lost");
        const end = patterns.phases?.endgame[side];
        if (end != null) add("endgame", end / 100);
        const grades = Array.from(p.classes ?? "", (c) => CLASSIFICATIONS[Number(c)]);
        for (const i of s?.forcing ?? []) if (grades[i]) add("tactics", !error(grades[i]));
        for (let i = 1; i < grades.length; i++)
            if (grades[i] && error(grades[i - 1])) add("recovery", !error(grades[i]));
    }
    return { values: out, reports };
}

// Chronological, disjoint windows. Never substitute a zero for missing reports.
export function history(games: Game[], scores: Map<string, Accuracy>, lines: Lines) {
    const count = Math.min(6, Math.floor(games.length / 5));
    return Array.from({ length: count }, (_, i) => {
        const batch = games.slice(
            Math.floor((i * games.length) / count),
            Math.floor(((i + 1) * games.length) / count),
        );
        return {
            from: batch[0].date,
            to: batch.at(-1)!.date,
            n: batch.length,
            ...dna(batch, scores, lines),
        };
    });
}
