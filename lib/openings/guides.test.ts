import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/lib/i18n/config';
import { after, BASICS, guideFor, GUIDES, judgeBasics, loadBasics, loadGuide, numbered, sans } from './guides';

const legal = (line: string[]) => { const c = new Chess(); for (const m of line) expect(c.move(m).san).toBe(m); return c; };

describe('opening guides', () => {
  it('have ten openings with legal lines, marks on real squares, and a start position inside the line', () => {
    expect(GUIDES).toHaveLength(10);
    for (const g of GUIDES) {
      legal(g.line);
      expect(g.start).toBeLessThan(g.line.length);
      expect(g.traps.length, g.id).toBeGreaterThanOrEqual(2);
      for (const m of g.marks.flat()) expect(m.from + m.to).toMatch(/^[a-h][1-8][a-h][1-8]$/);
      for (const t of g.traps) {
        legal(t.line);
        expect(t.bad).toBeLessThan(t.line.length); // the refutation is shown
      }
    }
    for (const b of BASICS) for (const m of b.accept) legal([...b.line, m]);
  });

  it.each(LOCALES)('are complete in %s: a text for every move, plan, trap and basics step', async (l) => {
    const full = (xs: string[]) => xs.forEach((x) => expect(x.trim().length).toBeGreaterThan(2));
    for (const g of GUIDES) {
      const x = await loadGuide(l, g.id);
      expect(x.moves, `${l}/${g.id}`).toHaveLength(g.line.length);
      expect(Object.keys(x.traps), `${l}/${g.id}`).toEqual(g.traps.map((t) => t.id));
      full([x.name, x.suits, ...x.moves.flat(), ...x.plans.w, ...x.plans.b, ...Object.values(x.traps).flatMap((t) => [t.title, t.text, t.fix])]);
      expect(x.moves.every((m) => m.length === 2)).toBe(true);
    }
    const b = await loadBasics(l);
    expect(Object.keys(b.steps)).toEqual(BASICS.map((s) => s.id));
    full([b.name, b.suits, ...Object.values(b.steps).flatMap((s) => [s.title, s.text, s.ask, s.good, s.hint])]);
  });

  it('never name their own move in the idea: it is the prompt of "Try it"', async () => {
    for (const l of LOCALES) for (const g of GUIDES) {
      const x = await loadGuide(l, g.id);
      x.moves.forEach(([idea], i) => expect(idea, `${l}/${g.id} ${numbered(g.line, i)}`).not.toMatch(new RegExp(`\\b${g.line[i].replace(/[+#]/g, '').slice(-2)}\\b`)));
    }
  });

  it('are found by the name the app gives an opening, or its ECO code', () => {
    expect(guideFor('Sicilian Defense')?.id).toBe('sicilian');
    expect(guideFor('B22')?.id).toBe('sicilian');
    expect(guideFor("Queen's Gambit Declined")?.id).toBe('queens-gambit');
    expect(guideFor('Vienna Game')).toBeUndefined();
  });

  it('takes every knight or bishop that comes out safely, and says when it would be lost', () => {
    const of = (id: string) => {
      const b = BASICS.find((x) => x.id === id)!, out: Record<string, string[]> = { right: [], loses: [], other: [] };
      for (const san of new Chess(after(b.line).fen).moves()) out[judgeBasics(b, san)].push(san);
      return { right: out.right.sort(), loses: out.loses, other: out.other };
    };
    expect(of('develop')).toMatchObject({ right: ['Bb5', 'Bc4', 'Bd3', 'Be2', 'Na3', 'Nc3', 'Ne2', 'Nf3', 'Nh3'], loses: ['Ba6'] });
    const once = of('once');
    expect(once).toMatchObject({ right: ['Bb5', 'Bc4', 'Bd3', 'Be2', 'Na3', 'Nc3'], loses: ['Ba6'] });
    expect(once.other).toEqual(expect.arrayContaining(['Ng1', 'Nxe5', 'Qe2', 'd4'])); // out already, the queen, a pawn
    expect(of('castle').right).toEqual(['O-O']);
  });

  it('reads a position and a move number out of a line', () => {
    expect(after(sans('e4 e5'), 1)).toEqual({ fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', lastMove: ['e2', 'e4'] });
    expect([numbered(sans('e4 e5'), 0), numbered(sans('e4 e5'), 1)]).toEqual(['1. e4', '1... e5']);
  });
});
