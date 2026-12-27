import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { DueItem } from '@/lib/plan/due';
import { before } from './day';
import { spotOf } from './scene';

const card = (fen: string) => ({ kind: 'cards', id: 'g:1', mistake: { fen } }) as unknown as DueItem;
/** The position after `moves` (SAN), and its last move. */
const after = (...moves: string[]) => { const c = new Chess(); let uci = ''; for (const m of moves) { const x = c.move(m); uci = x.from + x.to + (x.promotion ?? ''); } return { fen: c.fen(), uci }; };

describe('the day page: a position before it is played', () => {
  it('lets the piece that just moved name the square it really came from', () => {
    const { fen, uci } = after('e4', 'Nf6');
    const p = before(card(fen), uci, true)!;
    expect(p.on).toBe('f6');
    expect(p.say).toMatchObject({ who: 'f6', vars: { square: 'g8' } });
  });
  it('says nothing in the small panel, without a last move, after a promotion, or when the move does not fit the position', () => {
    const { fen, uci } = after('e4', 'Nf6');
    expect(before(card(fen), uci)!.say).toBeUndefined();
    expect(before(card(fen), undefined, true)).toMatchObject({ on: 'e1' });
    expect(before(card(fen), undefined, true)!.say).toBeUndefined();
    expect(before(card(fen), 'g2f3', true)!.say).toBeUndefined();
    expect(before(card('6kq/8/8/8/8/8/8/6K1 w - - 0 2'), 'h2h1q', true)!.say).toBeUndefined();
  });
  it('turns the camera inward at the edge of the board, from both sides', () => {
    for (const [fen, on] of [['4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'e1'], ['4k3/8/8/8/8/8/8/4K3 b - - 0 1', 'e8']]) {
      const p = before(card(fen))!;
      expect(p.on).toBe(on);
      expect(spotOf({ ...p, tone: 'calm', tilt: 0 }, on)[1]).toBeCloseTo(0.5 + 0.5 / 3.4); // your king stands low, the board above him
    }
    const p = before(card('4k3/8/8/n7/8/8/8/4K3 w - - 0 1'), 'c4a5', true)!;
    expect(spotOf({ ...p, tone: 'sun', tilt: 0 }, 'a5')[0]).toBeCloseTo(0.5 - 1.1 / 4.2);
  });
});
