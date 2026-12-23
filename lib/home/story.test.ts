import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { tryMove } from '@/lib/puzzles/line';
import { judge, STORIES } from './story';

describe.each(STORIES)('$id', (s) => {
  it('judges every legal move, and every reply is legal', () => {
    for (const m of new Chess(s.fen).moves({ verbose: true })) {
      const j = judge(s, m.lan), c = new Chess(m.after);
      if (j.q === 'lost') expect(j.line.length, m.lan).toBeGreaterThan(0);
      if (j.q === 'half') expect(s.half.split(' '), m.lan).toContain(m.lan);
      for (const u of j.line) expect(tryMove(c, u), `${m.lan}: ${u}`).toBeTruthy();
    }
    expect(judge(s, s.best).q).toBe('good');
    const c = new Chess(s.fen);
    for (const u of [s.uci, ...s.line]) c.move(u);
    expect(c.isCheckmate()).toBe(true);
  });
});
