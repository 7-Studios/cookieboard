#!/usr/bin/env node
/**
 * Builds the precomputed books of the opening trainer
 * (src/data/openingBook/<id>.json) with a local Stockfish.
 *
 *   node scripts/build-opening-book.ts /path/to/stockfish [opening-id ...]
 *
 * From the end of each opening's theory line, and of each of its
 * variations, the tree is expanded for
 * PLIES half-moves (VARIATION_PLIES from a variation): on the opponent's turn every move it may pick (any level),
 * on the user's turn its good moves. Every position reached, leaves included,
 * is analysed with MultiPV LINES to depth DEPTH. Runs with plain Node (type
 * stripping); it imports only files whose app imports are type-only.
 *
 * With BOOK_REUSE=1 positions already in the existing book file are kept
 * instead of analysed again (same depth and lines assumed).
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseUci } from "chessops";
import { Chess } from "chessops/chess";
import { makeFen, parseFen } from "chessops/fen";
import type { ScoreValue } from "../src/bindings/generated.ts";
import {
    type BookEntry,
    bookExpansion,
    bookKey,
    bookLines,
    encodeScore,
    type OpeningBook,
    theoryMoves,
} from "../src/utils/openingTrainer.ts";
import { TRAIN_OPENINGS } from "../src/utils/trainOpenings.ts";

const DEPTH = Number(process.env.BOOK_DEPTH ?? 18);
const LINES = Number(process.env.BOOK_LINES ?? 6);
const PLIES = Number(process.env.BOOK_PLIES ?? 4);
/** Variations go deeper into theory, so their trees are shallower. */
const VARIATION_PLIES = Number(process.env.BOOK_VARIATION_PLIES ?? 3);
const WORKERS = Number(process.env.BOOK_WORKERS ?? Math.max(1, availableParallelism() - 2));

const outDir =
    process.env.BOOK_OUT ??
    join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "openingBook");

class Engine {
    private proc;
    private waiting: ((line: string) => void) | null = null;

    constructor(path: string) {
        this.proc = spawn(path, [], { stdio: ["pipe", "pipe", "inherit"] });
        createInterface({ input: this.proc.stdout }).on("line", (line) => this.waiting?.(line));
    }

    private send(cmd: string) {
        this.proc.stdin.write(`${cmd}\n`);
    }

    private until(pred: (line: string) => boolean, onLine?: (line: string) => void) {
        return new Promise<void>((resolve) => {
            this.waiting = (line) => {
                onLine?.(line);
                if (pred(line)) {
                    this.waiting = null;
                    resolve();
                }
            };
        });
    }

    async init() {
        const ready = this.until((l) => l === "uciok");
        this.send("uci");
        await ready;
        this.send("setoption name Threads value 1");
        this.send("setoption name Hash value 64");
        this.send(`setoption name MultiPV value ${LINES}`);
        const ok = this.until((l) => l === "readyok");
        this.send("isready");
        await ok;
    }

    /** Top lines as [uci, score from White's view], best first. */
    async analyse(fen: string): Promise<BookEntry> {
        const white = fen.split(" ")[1] === "w";
        const lines = new Map<number, [string, number]>();
        const done = this.until(
            (l) => l.startsWith("bestmove"),
            (l) => {
                if (!l.startsWith("info ") || !l.includes(" pv ")) return;
                if (l.includes("lowerbound") || l.includes("upperbound")) return;
                const t = l.split(" ");
                const multipv = Number(t[t.indexOf("multipv") + 1] ?? 1);
                const kind = t[t.indexOf("score") + 1];
                const value = Number(t[t.indexOf("score") + 2]);
                const pv = t[t.indexOf("pv") + 1];
                const mover: ScoreValue =
                    kind === "mate" ? { type: "mate", value } : { type: "cp", value };
                const score: ScoreValue = white ? mover : { ...mover, value: -mover.value };
                lines.set(multipv, [pv, encodeScore(score)]);
            },
        );
        this.send(`position fen ${fen}`);
        this.send(`go depth ${DEPTH}`);
        await done;
        return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, line]) => line);
    }

    quit() {
        this.send("quit");
    }
}

async function buildOpening(engines: Engine[], id: string) {
    const opening = TRAIN_OPENINGS.find((o) => o.id === id);
    if (!opening) throw new Error(`Unknown opening ${id}`);
    const lineEnd = (line: string[]) => {
        const pos = Chess.default();
        for (const m of theoryMoves({ line })) pos.play(parseUci(m.uci)!);
        return makeFen(pos.toSetup());
    };
    // [fen, plies still to expand below it]
    const starts: [string, number][] = [
        [lineEnd(opening.line), PLIES],
        ...opening.variations.map((v): [string, number] => [lineEnd(v.line), VARIATION_PLIES]),
    ];

    const file = join(outDir, `${id}.json`);
    const known: Record<string, BookEntry> =
        process.env.BOOK_REUSE === "1" && existsSync(file)
            ? (JSON.parse(readFileSync(file, "utf8")) as OpeningBook).positions
            : {};
    const positions: Record<string, BookEntry> = {};
    let frontier = starts;
    let analysed = 0;
    for (let ply = 0; frontier.length > 0; ply++) {
        const byKey = new Map<string, [string, number]>();
        for (const [fen, left] of frontier) {
            const key = bookKey(fen)!;
            if (key in positions) continue;
            if ((byKey.get(key)?.[1] ?? -1) < left) byKey.set(key, [fen, left]);
        }
        const unique = [...byKey.entries()];
        const next: [string, number][] = [];
        let cursor = 0;
        await Promise.all(
            engines.map(async (engine) => {
                while (cursor < unique.length) {
                    const [key, [fen, left]] = unique[cursor++];
                    let entry = known[key];
                    if (!entry) {
                        entry = await engine.analyse(fen);
                        analysed++;
                    }
                    positions[key] = entry;
                    if (left === 0) continue;
                    const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
                    if (pos.isEnd()) continue;
                    const opponent = pos.turn !== opening.side;
                    for (const uci of bookExpansion(bookLines(entry, fen), pos.turn, opponent)) {
                        const child = pos.clone();
                        child.play(parseUci(uci)!);
                        next.push([makeFen(child.toSetup()), left - 1]);
                    }
                }
            }),
        );
        console.log(`${id}: ply ${ply}, ${unique.length} positions (${analysed} analysed so far)`);
        frontier = next;
    }

    const book: OpeningBook = { depth: DEPTH, positions };
    mkdirSync(outDir, { recursive: true });
    writeFileSync(file, `${JSON.stringify(book)}\n`);
    console.log(`${id}: ${Object.keys(positions).length} positions written`);
}

async function main() {
    const [path, ...ids] = process.argv.slice(2);
    if (!path) {
        console.error("usage: node scripts/build-opening-book.ts <stockfish> [opening-id ...]");
        process.exit(1);
    }
    const engines = Array.from({ length: WORKERS }, () => new Engine(path));
    await Promise.all(engines.map((e) => e.init()));
    for (const id of ids.length > 0 ? ids : TRAIN_OPENINGS.map((o) => o.id)) {
        await buildOpening(engines, id);
    }
    engines.forEach((e) => e.quit());
}

await main();
