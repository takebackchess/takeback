import { Chess, type Square } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { DOORS } from './heads';
import { STREAK, TIMED } from './runs';
import type { Panel } from './story';

const all: [string, Panel][] = [...Object.entries(DOORS), ...TIMED.map((p) => [p.cap!.key, p] as [string, Panel]), ...STREAK.map((p) => [p.cap!.key, p] as [string, Panel])];
const after = (moves: string) => { const c = new Chess(); moves.split(' ').forEach((m) => c.move(m)); return c.fen(); };

describe('the drawn scenes are true of their positions', () => {
  it.each(all)('%s: legal, the piece is there, and what aims at it does', (_, p) => {
    const c = new Chess(p.fen); // throws when the position is broken
    const man = c.get(p.on as Square)!;
    expect(man).toBeTruthy();
    // the side that has just moved is not in check: its move was legal
    const mover = c.turn() === 'w' ? 'b' : 'w', king = c.findPiece({ type: 'k', color: mover })[0];
    expect(c.attackers(king, c.turn())).toEqual([]);
    if (p.ghost) {
      expect(man.color).toBe(mover);
      expect(c.get(p.ghost as Square)).toBeUndefined();
    }
    if (p.beams) expect([...p.beams].sort()).toEqual(c.attackers(p.on as Square, man.color === 'w' ? 'b' : 'w').sort());
  });
  it('the mates are mate', () => {
    for (const p of [DOORS.general, TIMED[1], STREAK[1]]) expect(new Chess(p.fen).isCheckmate()).toBe(true);
  });
  it('the moves in the drawings can be played', () => {
    expect(after('e4 e5 a3 Qh4 h3 Qxe4+')).toBe(DOORS.games.fen);
    expect(after('e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Qf6')).toBe(DOORS.think.fen);
    expect(after('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7')).toBe(DOORS.quick.fen);
    expect(after('e4 c5 Nf3 Nc6 d4 cxd4 Nxd4')).toBe(TIMED[0].fen);
    expect(after('e4 d5 exd5 Qxd5 g3 Qxh1')).toBe(TIMED[2].fen);
    expect(after('e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#')).toBe(TIMED[1].fen);
    expect(after('e4 e5 d3 Bc5 a3 Qf6 h3 Qxf2#')).toBe(STREAK[1].fen);
  });
});
