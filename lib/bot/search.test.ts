import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { Position, uci } from "./board";
import { evaluate } from "./eval";
import { MATE, search } from "./search";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const best = (fen: string, depth: number) => {
  const r = search(Position.fromFen(fen), { depth });
  return r.best ? uci(r.best) : null;
};

/** Mirror ranks, swap piece colours, side to move, castling rights and the ep square. */
function flip(fen: string): string {
  const [placement, turn, castle, ep, half, full] = fen.split(" ");
  const swap = (s: string) => s.replace(/[a-zA-Z]/g, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
  const c = castle === "-" ? "-" : [...swap(castle)].sort((a, b) => (a < b ? -1 : 1)).join("");
  return [
    swap(placement.split("/").reverse().join("/")),
    turn === "w" ? "b" : "w",
    c,
    ep === "-" ? "-" : ep[0] + (9 - Number(ep[1])),
    half,
    full,
  ].join(" ");
}

describe("search", () => {
  it("finds mate in 1", () => {
    const r = search(Position.fromFen("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1"), { depth: 2 });
    expect(r.best && uci(r.best)).toBe("a1a8");
    expect(r.score).toBe(MATE - 1);
  });

  it("finds mate in 2 at depth 4", () => {
    const fen = "k7/8/2K5/8/8/8/8/7R w - - 0 1";
    const c = new Chess(fen);
    // Known: no mate in 1, but 1.Kb6 Kb8 2.Rh8# mates.
    expect(c.moves().some((m) => new Chess(fen).move(m).san.endsWith("#"))).toBe(false);
    const r = search(Position.fromFen(fen), { depth: 4 });
    expect(r.score).toBe(MATE - 3);
    for (const m of r.pv.slice(0, 3)) c.move(uci(m));
    expect(c.isCheckmate()).toBe(true);
  });

  it("takes a hanging queen", () => {
    expect(best("4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1", 2)).toBe("c3d5");
  });

  it("does not hang its own queen", () => {
    expect(best("4k3/8/2p5/3p4/8/8/8/3QK3 w - - 0 1", 2)).not.toBe("d1d5");
  });

  it("returns null with a mate score when checkmated", () => {
    const r = search(Position.fromFen("R5k1/5ppp/8/8/8/8/8/6K1 b - - 1 1"), { depth: 3 });
    expect(r.best).toBeNull();
    expect(r.score).toBe(-MATE);
  });

  it("returns null with 0 when stalemated", () => {
    const r = search(Position.fromFen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"), { depth: 3 });
    expect(r.best).toBeNull();
    expect(r.score).toBe(0);
  });

  it("treats a mate at halfmove 100 as a mate", () => {
    const r = search(Position.fromFen("6k1/5ppp/8/8/8/8/8/R5K1 w - - 99 80"), { depth: 2 });
    expect(r.score).toBe(MATE - 1);
  });

  it("respects maxNodes and still returns a legal move", () => {
    const r = search(Position.fromFen(START), { depth: 20, maxNodes: 5000 });
    expect(r.nodes).toBeLessThanOrEqual(5000 + 1000);
    expect(r.best).not.toBeNull();
    const tiny = search(Position.fromFen(START), { depth: 5, maxNodes: 3 });
    expect(tiny.best).not.toBeNull();
    expect(tiny.depth).toBe(0);
  });

  it("respects maxMs through now()", () => {
    let t = 0;
    const r = search(Position.fromFen(START), { depth: 20, maxMs: 100, now: () => (t += 1) });
    expect(r.best).not.toBeNull();
    expect(r.depth).toBeLessThan(20);
  });

  it("scores every root move at the last completed depth, best first", () => {
    const p = Position.fromFen(START);
    const r = search(p, { depth: 3 });
    expect(r.depth).toBe(3);
    expect(r.root).toHaveLength(20);
    expect(r.root[0].move).toBe(r.best);
    expect(r.root[0].score).toBe(r.score);
    for (let i = 1; i < r.root.length; i++) expect(r.root[i - 1].score).toBeGreaterThanOrEqual(r.root[i].score);
    expect(p.fen()).toBe(START);
  });

  it("is deterministic", () => {
    const fen = "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4";
    const a = search(Position.fromFen(fen), { depth: 4 });
    const b = search(Position.fromFen(fen), { depth: 4 });
    expect(a.pv.map(uci)).toEqual(b.pv.map(uci));
    expect(a.root.map((x) => [uci(x.move), x.score])).toEqual(b.root.map((x) => [uci(x.move), x.score]));
    expect(a.nodes).toBe(b.nodes);
  }, 20_000); // two depth-4 searches: under a loaded machine they can exceed the 5 s default
});

describe("search with top", () => {
  const FENS = {
    middlegame: "r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/2NBBN2/PP3PPP/R2Q1RK1 w - - 0 1",
    kiwipete: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
  };
  for (const [name, fen] of Object.entries(FENS)) {
    it(`matches the full window on the top 2: ${name}`, () => {
      const full = search(Position.fromFen(fen), { depth: 4 });
      const fast = search(Position.fromFen(fen), { depth: 4, top: 2 });
      const top2 = (r: typeof full) => r.root.slice(0, 2).map((x) => [uci(x.move), x.score]);
      expect(fast.best && uci(fast.best)).toBe(full.best && uci(full.best));
      expect(top2(fast)).toEqual(top2(full));
      expect(fast.root).toHaveLength(full.root.length);
      console.log(`${name} depth 4 nodes: full ${full.nodes}, top 2 ${fast.nodes}`);
    }, 60000);
  }
});

describe("evaluate", () => {
  const FENS = [
    START,
    "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
    "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
    "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",
    "6k1/5ppp/8/8/8/8/2P5/R5K1 b - - 0 1",
  ];
  for (const fen of FENS) {
    it(`is colour-symmetric: ${fen}`, () => {
      const e = evaluate(Position.fromFen(fen));
      const f = evaluate(Position.fromFen(flip(fen)));
      expect(f).toBe(e); // same side-to-move view, i.e. negated from the other side
    });
  }

  it("counts material from the side to move", () => {
    expect(evaluate(Position.fromFen("4k3/8/8/8/8/8/8/Q3K3 w - - 0 1"))).toBeGreaterThan(800);
    expect(evaluate(Position.fromFen("4k3/8/8/8/8/8/8/Q3K3 b - - 0 1"))).toBeLessThan(-800);
  });
});
