// Game Rating calibration, step 1: stream a Lichess monthly database (CC0,
// database.lichess.org) and keep a rating-stratified sample of blitz/rapid games,
// stopping once every band is full. Only the part of the file that is needed is
// downloaded.
//
//   node scripts/game-rating/sample.mjs <out.jsonl> [month=2026-10]
//
// Each output line: { id, tc, white, black, whiteElo, blackElo, moves: [uci...] }.
// A game is kept when one of its players falls in a band that still needs samples;
// both players' moves are analysed later, but only players in a band count.
import fs from "node:fs";
import { Readable, Transform } from "node:stream";
import zlib from "node:zlib";
import readline from "node:readline";
import { Chess } from "chessops/chess";
import { parseSan } from "chessops/san";
import { makeUci } from "chessops/util";

const [out, month = "2026-10"] = process.argv.slice(2);
const URL = `https://database.lichess.org/standard/lichess_db_standard_rated_${month}.pgn.zst`;

export const BAND_MIN = 400;
export const BAND_MAX = 2500; // last band 2500-2599
const quota = (band) => (band < 1100 ? 250 : 150);
const counts = new Map();
for (let b = BAND_MIN; b <= BAND_MAX; b += 100) counts.set(b, 0);
const bandOf = (elo) => Math.floor(elo / 100) * 100;
const needs = (elo) => counts.has(bandOf(elo)) && counts.get(bandOf(elo)) < quota(bandOf(elo));
const done = () => [...counts].every(([b, n]) => n >= quota(b));

function toUci(sanMoves) {
  const pos = Chess.default();
  const uci = [];
  for (const san of sanMoves) {
    const move = parseSan(pos, san);
    if (!move) return null;
    uci.push(makeUci(move));
    pos.play(move);
  }
  return uci;
}

const res = await fetch(URL);
if (!res.ok) throw new Error(`HTTP ${res.status}`);
// The files are seekable zstd: data frames mixed with skippable frames (magic
// 0x184D2A5?), and Node's decoder stops at the first skippable frame. This
// splitter walks the frame structure (header, blocks, checksum) and forwards
// only the data frames. The data frames use long windows, hence windowLogMax 31.
class FrameFilter extends Transform {
  buf = Buffer.alloc(0);
  _transform(chunk, _enc, cb) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const size = frameSize(this.buf);
      if (size === null) break;
      const magic = this.buf.readUInt32LE(0);
      if ((magic & 0xfffffff0) !== 0x184d2a50) this.push(this.buf.subarray(0, size));
      this.buf = this.buf.subarray(size);
    }
    cb();
  }
}
/** Size of the frame at the start of buf, or null if it is not complete yet. */
function frameSize(buf) {
  if (buf.length < 8) return null;
  const magic = buf.readUInt32LE(0);
  if ((magic & 0xfffffff0) === 0x184d2a50) {
    const n = 8 + buf.readUInt32LE(4);
    return buf.length >= n ? n : null;
  }
  if (magic !== 0xfd2fb528) throw new Error(`Bad zstd magic ${magic.toString(16)}`);
  const fhd = buf[4];
  const single = (fhd >> 5) & 1;
  const fcsFlag = fhd >> 6;
  const fcsSize = [single ? 1 : 0, 2, 4, 8][fcsFlag];
  const dictSize = [0, 1, 2, 4][fhd & 3];
  let pos = 5 + (single ? 0 : 1) + dictSize + fcsSize;
  for (;;) {
    if (buf.length < pos + 3) return null;
    const h = buf[pos] | (buf[pos + 1] << 8) | (buf[pos + 2] << 16);
    const last = h & 1;
    const type = (h >> 1) & 3;
    const bsize = h >>> 3;
    pos += 3 + (type === 1 ? 1 : bsize);
    if (last) break;
  }
  if ((fhd >> 2) & 1) pos += 4;
  return buf.length >= pos ? pos : null;
}
const input = Readable.fromWeb(res.body)
  .pipe(new FrameFilter())
  .pipe(zlib.createZstdDecompress({ params: { [zlib.constants.ZSTD_d_windowLogMax]: 31 } }));
const lines = readline.createInterface({ input, crlfDelay: Infinity });
const outStream = fs.createWriteStream(out);

let headers = {};
let seen = 0;
let kept = 0;
const started = Date.now();
for await (const line of lines) {
  if (line.startsWith("[")) {
    const m = /^\[(\w+) "(.*)"\]$/.exec(line);
    if (m) headers[m[1]] = m[2];
    continue;
  }
  if (!line.startsWith("1.")) continue;
  seen++;
  const h = headers;
  headers = {};
  const [base] = (h.TimeControl ?? "-").split("+").map(Number);
  const speed = /Blitz/.test(h.Event) ? "blitz" : /Rapid/.test(h.Event) ? "rapid" : null;
  if (!speed || !(base >= 180) || h.Termination !== "Normal" || h.Variant) continue;
  const we = Number(h.WhiteElo);
  const be = Number(h.BlackElo);
  if (!(needs(we) || needs(be))) continue;
  const san = line
    .replace(/\{[^}]*\}/g, "")
    .replace(/\d+\.(\.\.)?/g, "")
    .split(/\s+/)
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t))
    .map((t) => t.replace(/[?!]+$/, ""));
  if (san.length < 20) continue;
  const moves = toUci(san);
  if (!moves) continue;
  for (const e of [we, be]) if (needs(e)) counts.set(bandOf(e), counts.get(bandOf(e)) + 1);
  kept++;
  outStream.write(
    `${JSON.stringify({ id: h.Site?.split("/").pop(), tc: h.TimeControl, speed, white: h.White, black: h.Black, whiteElo: we, blackElo: be, moves })}\n`,
  );
  if (seen % 200000 === 0)
    console.error(
      `${seen} seen, ${kept} kept, ${Math.round((Date.now() - started) / 1000)}s`,
      JSON.stringify(Object.fromEntries(counts)),
    );
  if (done()) break;
}
outStream.end();
console.error(`done: ${seen} seen, ${kept} kept`, JSON.stringify(Object.fromEntries(counts)));
process.exit(0);
