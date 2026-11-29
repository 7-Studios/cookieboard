// Game Rating calibration, step 2: analyse the sampled games with Stockfish
// (MultiPV 2, fixed depth, one thread per process, several processes) and store
// the scores of every position.
//
//   node scripts/game-rating/analyze.mjs <sample.jsonl> <analysis.jsonl> <stockfish.exe> [depth=14] [procs=10]
//
// Output line per game: { id, whiteElo, blackElo, speed, moves, legal: [n...],
// scores: [[best, second|null]...] } where scores[i] is for the position after i
// moves, from the side to move ({ type: "cp" | "mate", value }), null when the game
// is over in that position. Resumable: games already in the output are skipped.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { Chess } from "chessops/chess";
import { parseUci } from "chessops/util";

const [sampleFile, outFile, sfPath, depthArg = "14", procsArg = "10"] = process.argv.slice(2);
const DEPTH = Number(depthArg);
const PROCS = Number(procsArg);

const games = fs
  .readFileSync(sampleFile, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const done = new Set(
  fs.existsSync(outFile)
    ? fs
        .readFileSync(outFile, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l).id)
    : [],
);
const todo = games.filter((g) => !done.has(g.id));
const out = fs.createWriteStream(outFile, { flags: "a" });
console.error(`${games.length} games, ${done.size} done, ${todo.length} to go`);

function engine() {
  const p = spawn(sfPath, [], { stdio: ["pipe", "pipe", "ignore"] });
  let buf = "";
  let waiter = null;
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      waiter?.(line);
    }
  });
  const send = (s) => p.stdin.write(`${s}\n`);
  const until = (pred, onLine) =>
    new Promise((resolve) => {
      waiter = (l) => {
        onLine?.(l);
        if (pred(l)) {
          waiter = null;
          resolve();
        }
      };
    });
  return {
    async init() {
      send("uci");
      await until((l) => l === "uciok");
      send("setoption name Threads value 1");
      send("setoption name Hash value 32");
      send("setoption name MultiPV value 2");
      send("isready");
      await until((l) => l === "readyok");
    },
    async analyse(moves) {
      send(`position startpos${moves.length ? ` moves ${moves.join(" ")}` : ""}`);
      const lines = [null, null];
      send(`go depth ${DEPTH}`);
      await until(
        (l) => l.startsWith("bestmove"),
        (l) => {
          const m = / multipv (\d) score (cp|mate) (-?\d+)/.exec(l);
          if (m && / depth (\d+)/.exec(l)) {
            lines[Number(m[1]) - 1] = { type: m[2], value: Number(m[3]) };
          }
        },
      );
      return lines;
    },
    async newGame() {
      send("ucinewgame");
      send("isready");
      await until((l) => l === "readyok");
    },
    quit: () => send("quit"),
  };
}

const CASTLE = { e1h1: "e1g1", e1a1: "e1c1", e8h8: "e8g8", e8a8: "e8c8" };
function standardUci(pos, move) {
  const from = parseUci(move).from;
  return CASTLE[move] && pos.board.get(from)?.role === "king" ? CASTLE[move] : move;
}

let next = 0;
let finished = 0;
const started = Date.now();
async function worker() {
  const e = engine();
  await e.init();
  while (next < todo.length) {
    const g = todo[next++];
    await e.newGame();
    const pos = Chess.default();
    const legal = [];
    const scores = [];
    const uci = []; // standard UCI for the engine (chessops writes castling as king takes rook)
    for (let i = 0; i <= g.moves.length; i++) {
      const n = [...pos.allDests().values()].reduce((s, d) => s + d.size(), 0);
      legal.push(n);
      scores.push(n === 0 ? null : await e.analyse(uci));
      if (i < g.moves.length) {
        const move = parseUci(g.moves[i]);
        uci.push(standardUci(pos, g.moves[i]));
        pos.play(move);
      }
    }
    out.write(`${JSON.stringify({ ...g, legal, scores })}\n`);
    finished++;
    if (finished % 25 === 0) {
      const s = (Date.now() - started) / 1000;
      console.error(
        `${finished}/${todo.length} games, ${Math.round(s)}s, eta ${Math.round(((todo.length - finished) * s) / finished / 60)} min`,
      );
    }
  }
  e.quit();
}
await Promise.all(Array.from({ length: PROCS }, worker));
out.end();
console.error("done");
