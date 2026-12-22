import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress, zstdCompressSync } from "node:zlib";
import { bandOf, boardField, createSampler, keep, parseRow, pieceCount, safeOutDir, shardKeys, stripSkippable, toTuple } from "./puzzles-lib.mjs";

const lines = readFileSync(new URL("./fixtures/puzzles-sample.csv", import.meta.url), "utf8")
  .split("\n").filter(Boolean);
const rows = lines.map(parseRow);

describe("puzzles-lib", () => {
  it("parseRow: header null, row parsed", () => {
    expect(rows[0]).toBeNull();
    const p = rows[1];
    expect(p.rating).toBe(1210);
    expect(p.themes).toEqual(["mateIn1", "short"]);
    expect(p.game).toBe("abcdEFG0/white#24");
    expect(parseRow("a,b,c")).toBeNull();
    expect(parseRow("a,b,c,x,0,0,0,t,g")).toBeNull();
  });
  it("fixture is legal, spans 3 bands, has one low-popularity row", () => {
    const ps = rows.slice(1);
    expect(ps).toHaveLength(12);
    expect(new Set(ps.map((p) => bandOf(p.rating))).size).toBe(3);
    expect(ps.filter((p) => !keep(p))).toHaveLength(1);
    for (const p of ps) {
      const c = new Chess(p.fen);
      for (const m of p.moves.split(" ")) {
        expect(() => c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }), p.id).not.toThrow();
      }
    }
  });
  it("keep", () => {
    const b = { popularity: 80, plays: 500 };
    expect(keep(b)).toBe(true);
    expect(keep({ ...b, popularity: 79 })).toBe(false);
    expect(keep({ ...b, plays: 499 })).toBe(false);
  });
  it("bandOf", () => {
    expect(bandOf(1499)).toBe(1400);
    expect(bandOf(1500)).toBe(1500);
  });
  it("shardKeys skips length/source themes", () => {
    expect(shardKeys(["fork", "short", "master"])).toEqual(["mix", "fork"]);
  });
  it("sampler caps and is deterministic", () => {
    const run = () => {
      const s = createSampler(2, 7);
      for (let i = 0; i < 10; i++) s.add("k", i);
      return s.result();
    };
    expect(run().get("k")).toHaveLength(2);
    expect(run()).toEqual(run());
  });
  it("toTuple", () => {
    expect(toTuple(rows[1])).toEqual([rows[1].id, rows[1].fen, "g8f6 h5f7", 1210, "mateIn1 short", "abcdEFG0/white#24"]);
  });
  it("safeOutDir posix", () => {
    const cwd = "/a/b/proj";
    for (const o of ["", ".", "/", "..", "../.."]) expect(() => safeOutDir(o, cwd, "linux"), o).toThrow();
    expect(safeOutDir("public/puzzles", cwd, "linux")).toBe("/a/b/proj/public/puzzles");
  });
  it("safeOutDir win32 is case-insensitive", () => {
    const w = (s) => s.replaceAll("/", String.fromCharCode(92)); // backslash paths
    const cwd = w("C:/Work/App");
    for (const o of ["c:/work/app", w("C:/WORK"), w("c:/"), w("D:/x"), "c:/WORK/app/.."]) {
      expect(() => safeOutDir(o, cwd, "win32"), o).toThrow();
    }
    const ok = w("C:/Work/App/public/puzzles");
    expect(safeOutDir(w("public/puzzles"), cwd, "win32")).toBe(ok);
    expect(safeOutDir(ok, cwd, "win32")).toBe(ok);
  });
  it("safeOutDir allows a child named ..foo", () => {
    expect(safeOutDir("..foo", "/a/b", "linux")).toBe("/a/b/..foo");
  });
});

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const skippable = (payload, nib = 0) => Buffer.concat([u32(0x184d2a50 + nib), u32(payload.length), payload]);
const run = async (input, step, ...more) => {
  const out = [];
  const chunks = [];
  for (let i = 0; i < input.length; i += step) chunks.push(input.subarray(i, i + step));
  await pipeline(Readable.from(chunks), stripSkippable(), ...more, async (s) => { for await (const c of s) out.push(c); });
  return Buffer.concat(out);
};

describe("stripSkippable", () => {
  const f1 = Buffer.from("28b52ffd0102030405", "hex");
  const f2 = Buffer.from("28b52ffdaabbccdd", "hex");
  const input = Buffer.concat([
    skippable(u32(f1.length)), f1, skippable(u32(f2.length), 3), f2, skippable(Buffer.from("seektable")),
  ]);
  it("drops skippable frames, any chunking", async () => {
    for (const step of [1, 3, 7, 1000]) expect(await run(input, step)).toEqual(Buffer.concat([f1, f2]));
  });
  it("passes a plain stream through", async () => {
    expect(await run(f1, 2)).toEqual(f1);
  });
  it("round-trips real pzstd-style zstd", async () => {
    const parts = ["hello ", "world"].map((s) => zstdCompressSync(Buffer.from(s)));
    const pz = Buffer.concat(parts.flatMap((p) => [skippable(u32(p.length)), p]));
    for (const step of [1, 64]) expect((await run(pz, step, createZstdDecompress())).toString()).toBe("hello world");
  });
});

describe("memory positions", () => {
  const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  it("pieceCount / boardField", () => {
    expect(pieceCount(START)).toBe(32);
    expect(pieceCount("4k3/8/8/8/8/8/8/4K3 w - - 0 1")).toBe(2);
    expect(boardField(START)).toBe("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR");
  });
  it("build-memory writes real.json keyed by masterVsMaster piece counts", () => {
    const out = ".superpowers/tmp-mem";
    try {
      execFileSync(process.execPath, ["scripts/build-memory.mjs", "scripts/fixtures/puzzles-sample.csv"], {
        env: { ...process.env, OUT: out }, stdio: "pipe",
      });
      const j = JSON.parse(readFileSync(`${out}/real.json`, "utf8"));
      const want = rows.slice(1).filter((p) => keep(p) && p.themes.includes("masterVsMaster"));
      expect(want.length).toBeGreaterThan(0);
      expect(Object.keys(j.positions).sort()).toEqual([...new Set(want.map((p) => String(pieceCount(p.fen))))].sort());
      expect(Object.values(j.positions).flat().sort()).toEqual(want.map((p) => boardField(p.fen)).sort());
      expect(j.source).toBe("lichess_db_puzzle.csv.zst");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
