import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { Position, parseUci, perft, uci } from "./board";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const KIWI = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1";
const POS3 = "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1";
const POS4 = "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1";
const POS5 = "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8";

const PERFT: [string, string, number[]][] = [
  ["start", START, [20, 400, 8902, 197281]],
  ["kiwipete", KIWI, [48, 2039, 97862]],
  ["pos3", POS3, [14, 191, 2812, 43238]],
  ["pos4", POS4, [6, 264, 9467]],
  ["pos5", POS5, [44, 1486, 62379]],
];

describe("perft", () => {
  for (const [name, fen, counts] of PERFT) {
    it(name, () => {
      const p = Position.fromFen(fen);
      counts.forEach((n, i) => expect(perft(p, i + 1)).toBe(n));
      expect(p.fen()).toBe(fen);
    });
  }
});

describe("fen round-trip", () => {
  for (const [name, fen] of PERFT) it(name, () => expect(Position.fromFen(fen).fen()).toBe(fen));
});

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("differential vs chess.js", () => {
  it("300 random positions from start and kiwipete", () => {
    const rand = mulberry32(12345);
    const mismatches: string[] = [];
    for (let i = 0; i < 300; i++) {
      const c = new Chess(i % 2 ? KIWI : START);
      const plies = Math.floor(rand() * 60);
      for (let k = 0; k < plies && !c.isGameOver(); k++) {
        const ms = c.moves();
        c.move(ms[Math.floor(rand() * ms.length)]);
      }
      const want = c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? "")).sort();
      const got = Position.fromFen(c.fen()).legalMoves().map(uci).sort();
      if (want.join() !== got.join()) {
        mismatches.push(
          `${c.fen()} missing=[${want.filter((m) => !got.includes(m))}] extra=[${got.filter((m) => !want.includes(m))}]`,
        );
      }
    }
    if (mismatches.length) console.log(mismatches.join("\n"));
    expect(mismatches).toEqual([]);
  }, 20_000); // CPU-heavy: under the full parallel run it can exceed the 5 s default
});

describe("draws", () => {
  it("threefold by knight shuffles", () => {
    const p = Position.fromFen(START);
    const seq = ["g1f3", "g8f6", "f3g1", "f6g8"];
    for (let r = 0; r < 2; r++) {
      for (const u of seq) {
        expect(p.isDraw()).toBe(false);
        const m = parseUci(p, u);
        expect(m).not.toBeNull();
        p.make(m!);
      }
    }
    expect(p.isDraw()).toBe(true);
    p.unmake();
    expect(p.isDraw()).toBe(false);
  });
  it("K v K", () => expect(Position.fromFen("8/8/4k3/8/8/4K3/8/8 w - - 0 1").isDraw()).toBe(true));
  it("K+N v K", () => expect(Position.fromFen("8/8/4k3/8/8/4K3/5N2/8 w - - 0 1").isDraw()).toBe(true));
  it("K+B v K+B same colour, but not opposite colours", () => {
    expect(Position.fromFen("8/2b5/4k3/8/8/4K3/5B2/8 w - - 0 1").isDraw()).toBe(true);
    expect(Position.fromFen("8/3b4/4k3/8/8/4K3/5B2/8 w - - 0 1").isDraw()).toBe(false);
  });
  it("K+R v K is not a draw; 50-move rule is", () => {
    expect(Position.fromFen("8/8/4k3/8/8/4K3/5R2/8 w - - 0 1").isDraw()).toBe(false);
    expect(Position.fromFen("8/8/4k3/8/8/4K3/5R2/8 w - - 100 80").isDraw()).toBe(true);
  });
});

describe("make/unmake", () => {
  it("restores fen and hash for every legal move in kiwipete", () => {
    const p = Position.fromFen(KIWI);
    const h = p.hash();
    for (const m of p.legalMoves()) {
      p.make(m);
      p.unmake();
      expect(p.fen()).toBe(KIWI);
      expect(p.hash()).toBe(h);
    }
  });
  it("incremental hash equals hash of the same position from FEN", () => {
    const p = Position.fromFen(KIWI);
    for (const m of p.legalMoves()) {
      p.make(m);
      expect(p.hash()).toBe(Position.fromFen(p.fen()).hash());
      p.unmake();
    }
  });
  it("parseUci rejects illegal moves; inCheck works", () => {
    const p = Position.fromFen(START);
    expect(parseUci(p, "e2e5")).toBeNull();
    expect(parseUci(p, "e2e4")).not.toBeNull();
    expect(Position.fromFen("4k3/8/8/8/8/8/8/4K2r w - - 0 1").inCheck()).toBe(true);
  });
});
