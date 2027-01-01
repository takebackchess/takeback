import { expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { isPawnBreak } from '@/lib/analysis/tags';
import { LESSONS, SOURCE } from './lesson';
import { exampleOf, isExample } from './example';

it('every lesson without puzzles has one position of its own, with a line that can be played (350)', () => {
  for (const id of LESSONS) {
    const x = exampleOf(id);
    expect([id, !!x]).toEqual([id, !SOURCE[id].themes.length]);
    if (!x) continue;
    expect(isExample(x)).toBe(true);
    const c = new Chess(x.m.fen);
    for (const u of x.solution) expect(() => c.move({ from: u.slice(0, 2), to: u.slice(2, 4) }), `${id} ${u}`).not.toThrow();
  }
  expect(isPawnBreak(exampleOf('pawn_break')!.m.fen, exampleOf('pawn_break')!.solution[0])).toBe(true);
});
