import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { LEVELS, chooseMove, mulberry32 } from "./levels.ts";
import { Position, uci } from "./board.ts";
import { search } from "./search.ts";

describe("levels", () => {
  it("has the 8 named levels", () => {
    expect(LEVELS.map((l) => l.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(LEVELS[7].name).toBe("Takeback");
  });

  it("level 8 plays the mate in 1", () => {
    const fen = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
    expect(chooseMove(fen, 8, () => 0)).toBe("a1a8");
  });

  it("never blunders a found mate, even when noise says to", () => {
    const fen = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";
    for (let lv = 1; lv <= 8; lv++) expect(chooseMove(fen, lv, () => 0)).toBe("a1a8");
  });

  it("noise picks only from the top N, and within 300 cp above level 1", () => {
    // Nxd4 wins a free queen: the other top moves are far more than 300 cp worse.
    const fen = "rnb1kbnr/pppppppp/8/8/3q4/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 3";
    for (const lv of [1, 2]) {
      const L = LEVELS[lv - 1];
      const r = search(Position.fromFen(new Chess(fen).fen()), { depth: L.depth, top: L.topN });
      const top = r.root.slice(0, L.topN);
      const ok = top.filter((x) => lv === 1 || x.score >= r.score - 300).map((x) => uci(x.move));
      for (let k = 0; k < L.topN; k++) {
        const seq = [0, k / L.topN];
        let i = 0;
        expect(ok).toContain(chooseMove(fen, lv, () => seq[i++ % 2]));
      }
    }
  });

  it("every level mates a bare king with a queen or a rook, instead of repeating", () => {
    const starts = ["8/8/8/3k4/8/8/8/KQ6 w - - 0 1", "8/8/3k4/8/8/8/8/KR6 w - - 0 1", "kr6/8/8/8/3K4/8/8/8 b - - 0 1"];
    for (const lv of [1, 3, 8]) for (const [i, fen] of starts.entries()) {
      const c = new Chess(fen), bot = c.turn(), rand = mulberry32(lv * 10 + i);
      while (!c.isGameOver()) {
        const ms = c.moves();
        c.move(c.turn() === bot ? chooseMove(c.fen(), lv, rand)! : ms[Math.floor(rand() * ms.length)]);
      }
      expect(c.isCheckmate(), `level ${lv}, ${fen}: ${c.fen()}`).toBe(true);
    }
  }, 60000);

  it("returns null with no legal moves and throws on a bad FEN", () => {
    expect(chooseMove("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", 3, () => 0)).toBeNull();
    expect(() => chooseMove("nonsense", 3, () => 0)).toThrow();
  });

  for (const lv of LEVELS.map((l) => l.id)) {
    it(`level ${lv} self-play is always legal`, () => {
      for (let g = 0; g < 4; g++) {
        const rand = mulberry32(lv * 100 + g);
        const c = new Chess();
        for (let ply = 0; ply < (lv >= 7 ? 8 : lv >= 5 ? 60 : 120) && !c.isGameOver(); ply++) {
          const mv = chooseMove(c.fen(), lv, rand);
          expect(mv).not.toBeNull();
          const legal = c.moves({ verbose: true }).map((m) => m.lan);
          expect(legal).toContain(mv);
          c.move(mv!);
        }
      }
    }, 60000);
  }
});
