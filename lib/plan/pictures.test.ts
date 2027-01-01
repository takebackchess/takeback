import { Chess, type Square } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { TAGS } from '@/lib/analysis/tags';
import plan from '@/messages/en/plan.json';
import { ART, partArt, partName, straight } from './pictures';

describe('the drawings of a session', () => {
  it('shows positions that can be played', () => {
    for (const [name, a] of Object.entries(ART)) if (name !== 'think') expect(() => new Chess(a.fen), name).not.toThrow();
  });
  it('a line of attack runs only from a piece that attacks', () => {
    const c = new Chess(ART.fork.fen);
    for (const [from, to] of ART.fork.aims) expect(c.attackers(to as Square, 'w')).toContain(from);
  });
  it('the mistake is a mate in one on the back rank', () => {
    const c = new Chess(ART.mistakes.fen);
    c.move('Rd8');
    expect(c.isCheckmate()).toBe(true);
  });
  it('a picture stays on the board', () => {
    expect(straight({ fen: ART.level.fen, me: 'w', on: 'h8', tone: 'red', span: 4, tilt: 3, dx: 1 })).toMatchObject({ tilt: 0, dx: -1.5, dy: 1.1 });
    expect(straight({ fen: ART.level.fen, me: 'b', on: 'd4', tone: 'red', span: 4 })).toMatchObject({ dx: 0, dy: 0 });
  });
  it('every pattern has a name and a drawing', () => {
    const why = { key: 'plan.min' as const };
    for (const tag of [...TAGS, undefined]) {
      const p = { kind: 'pattern' as const, tag, why }, key = partName(p);
      if (key.startsWith('plan.')) expect(plan).toHaveProperty([key]);
      expect(partArt(p).fen).toBeTruthy();
    }
  });
});
