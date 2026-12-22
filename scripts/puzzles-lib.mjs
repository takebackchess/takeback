import path from "node:path";
import { Transform } from "node:stream";
const SKIP = new Set(["short", "long", "veryLong", "oneMove", "master", "masterVsMaster", "superGM"]);
const PREFIX = "https://lichess.org/";

export function parseRow(line) {
  const f = line.split(",");
  if (f.length < 9) return null;
  const rating = Number(f[3]);
  if (!Number.isFinite(rating) || f[3] === "") return null; // header has "Rating"
  const game = f[8].startsWith(PREFIX) ? f[8].slice(PREFIX.length) : f[8];
  return {
    id: f[0], fen: f[1], moves: f[2], rating,
    popularity: Number(f[5]), plays: Number(f[6]),
    themes: f[7].split(" ").filter(Boolean), game,
  };
}

export const keep = (p) => p.popularity >= 80 && p.plays >= 500;
export const bandOf = (rating) => Math.floor(rating / 100) * 100;
export const shardKeys = (themes) => ["mix", ...themes.filter((t) => !SKIP.has(t))];
export const toTuple = (p) => [p.id, p.fen, p.moves, p.rating, p.themes.join(" "), p.game];

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSampler(cap = 300, seed = 1) {
  const rand = mulberry32(seed);
  const seen = new Map();
  const res = new Map();
  return {
    add(key, item) {
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      let a = res.get(key);
      if (!a) res.set(key, (a = []));
      if (a.length < cap) a.push(item);
      else {
        const j = Math.floor(rand() * n);
        if (j < cap) a[j] = item;
      }
    },
    result: () => res,
  };
}

// OUT is rm -rf-ed, so it must be a strict descendant of cwd (case-insensitive on win32).
export function safeOutDir(out, cwd, platform = process.platform) {
  const p = platform === "win32" ? path.win32 : path.posix;
  const fold = (s) => (platform === "win32" ? s.toLowerCase() : s);
  const r = p.resolve(cwd, out);
  const rel = p.relative(fold(cwd), fold(r));
  if (!out.trim() || !rel || rel === ".." || rel.startsWith(".." + p.sep) || p.isAbsolute(rel)) {
    throw new Error(`unsafe OUT directory: "${out}" (must be inside ${cwd})`);
  }
  return r;
}

// pzstd layout: each zstd frame is preceded by a skippable frame whose 4-byte payload is the
// frame size. Node rejects skippable frames, so drop them and pass data frames through.
export function stripSkippable() {
  let mode = "magic"; // magic | len | skip | data | all
  let hdr = Buffer.alloc(0);
  let remain = 0, plen = 0, size = null, payload = [];
  return new Transform({
    transform(chunk, _enc, cb) {
      let b = chunk;
      while (b.length) {
        if (mode === "all") { this.push(b); break; }
        if (mode === "data" || mode === "skip") {
          const n = Math.min(remain, b.length);
          if (mode === "data") this.push(b.subarray(0, n));
          else if (plen === 4) payload.push(b.subarray(0, n));
          b = b.subarray(n);
          remain -= n;
          if (!remain) {
            if (mode === "skip" && plen === 4) size = Buffer.concat(payload).readUInt32LE(0);
            mode = "magic";
          }
          continue;
        }
        const take = Math.min(4 - hdr.length, b.length);
        hdr = Buffer.concat([hdr, b.subarray(0, take)]);
        b = b.subarray(take);
        if (hdr.length < 4) break;
        if (mode === "magic") {
          if ((hdr.readUInt32LE(0) & 0xfffffff0) >>> 0 === 0x184d2a50) mode = "len";
          else if (size === null) { this.push(hdr); mode = "all"; }
          else { this.push(hdr); remain = Math.max(size - 4, 0); size = null; mode = remain ? "data" : "magic"; }
        } else {
          plen = hdr.readUInt32LE(0);
          payload = [];
          remain = plen;
          mode = plen ? "skip" : "magic";
        }
        hdr = Buffer.alloc(0);
      }
      cb();
    },
    flush(cb) {
      if (hdr.length && mode === "magic") this.push(hdr); // truncated tail: let the decompressor complain
      cb();
    },
  });
}

export const boardField = (fen) => fen.split(" ")[0];
export const pieceCount = (fen) => boardField(fen).replace(/[^a-zA-Z]/g, "").length;
