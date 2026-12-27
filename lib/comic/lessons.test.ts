import { Chess, type Square } from 'chess.js';
import { describe, expect, it } from 'vitest';
import classics from '../../public/masters/classics.json';
import type { LessonStep } from '@/lib/masters/lessons';
import { GAME_ART, LESSON_ART } from './lessons';

const sq = (s: string) => s as Square;
/** The same board with the other side to move: what is threatened. */
const passed = (fen: string) => { const [b, turn, castling] = fen.split(' '); return new Chess(`${b} ${turn === 'w' ? 'b' : 'w'} ${castling} - 0 1`); };
/** The board without the piece on `s`. */
const without = (fen: string, s: string) => { const c = new Chess(fen); c.remove(sq(s)); return c; };
const board = (id: keyof typeof LESSON_ART) => new Chess(LESSON_ART[id].fen);

describe('the lesson covers', () => {
  it.each(Object.entries(LESSON_ART))('%s: a legal board, every beam an attack, the last move possible', (_, a) => {
    const c = new Chess(a.fen);
    expect(c.get(sq(a.on))).toBeTruthy();
    for (const [from, at] of a.aims ?? []) {
      const by = c.get(sq(from))!, prey = c.get(sq(at))!;
      expect(prey.color).not.toBe(by.color);
      expect(c.attackers(sq(at), by.color)).toContain(from);
    }
    // the side that has just moved did not leave its own king in check
    const king = c.findPiece({ type: 'k', color: c.turn() === 'w' ? 'b' : 'w' })[0];
    expect(c.attackers(king, c.turn())).toEqual([]);
    if (a.ghost) { // take the move back and play it again
      const p = c.get(sq(a.on))!, before = passed(a.fen);
      before.remove(sq(a.on)); before.put(p, sq(a.ghost));
      expect(before.move({ from: a.ghost, to: a.on }).after.split(' ')[0]).toBe(a.fen.split(' ')[0]);
    }
  });
  it('the fork: the king has to go and the rook is lost', () => {
    const c = board('missed_fork');
    expect(c.inCheck()).toBe(true);
    for (const m of c.moves({ verbose: true })) expect(new Chess(m.after).moves()).toContain('Nxa8');
  });
  it('the pinned bishop cannot leave its line, the king is behind it', () => {
    const { fen } = LESSON_ART.missed_pin;
    expect(new Chess(fen).inCheck()).toBe(false);
    expect(without(fen, 'd7').attackers('f7', 'w')).toEqual(['b7']);
  });
  it('the skewer: the king in front has to go, and the queen behind it is lost', () => {
    const c = board('missed_skewer');
    expect(c.inCheck()).toBe(true);
    for (const m of c.moves({ verbose: true })) expect(new Chess(m.after).moves()).toContain('Rxg5');
  });
  it('the discovered attack: the rook gives check, the knight that opened its line wins the queen', () => {
    const c = board('missed_discovered');
    expect(c.attackers('e8', 'w')).toEqual(['e6']);
    for (const m of c.moves({ verbose: true })) expect(new Chess(m.after).moves({ verbose: true }).some((x) => x.captured === 'q')).toBe(true);
  });
  it('the loose knight: nobody guards it', () => expect(board('hung_piece').attackers('e4', 'b')).toEqual([]));
  it('the quiet move: no check, and mate whatever comes', () => {
    const c = board('quiet_move_missed'), replies = c.moves({ verbose: true });
    expect(c.inCheck()).toBe(false);
    expect(replies.length).toBeGreaterThan(0);
    for (const m of replies) expect(new Chess(m.after).moves().some((x) => x.endsWith('#'))).toBe(true);
  });
  it('the two mates are mate, on the back rank behind its own pawns', () => {
    expect(board('missed_mate').isCheckmate()).toBe(true);
    const c = board('back_rank');
    expect(c.isCheckmate()).toBe(true);
    expect(['f7', 'g7', 'h7'].map((s) => c.get(sq(s))).every((p) => p?.type === 'p' && p.color === 'b')).toBe(true);
  });
  it('the blunder check: they threaten mate on f2', () => expect(passed(LESSON_ART.allowed_tactic.fen).moves()).toContain('Qxf2#'));
  it('the defence: the only move out of the check', () => {
    expect(new Chess('6k1/5ppp/8/8/8/3B4/5PPP/3r2K1 w - - 0 30').moves()).toEqual(['Bf1']);
  });
  it('the outpost has a pawn behind it and no pawn can chase it; the worst piece has no move', () => {
    const c = board('allowed_counterplay');
    expect(c.attackers('d4', 'b').some((s) => c.get(s)!.type === 'p')).toBe(true);
    expect(c.findPiece({ type: 'p', color: 'w' }).filter((s) => 'ce'.includes(s[0]) && Number(s[1]) < 4)).toEqual([]);
    expect(board('passive_piece').moves({ square: 'c1' })).toEqual([]);
  });
});

it.each(Object.entries(GAME_ART))('the cover of %s is the game at its first question, and does not point at the answer', async (id, a) => {
  const { steps } = (await import(`../../public/masters/lessons/${id}.json`)) as { steps: LessonStep[] };
  const { to, task } = steps.find((s) => s.task)!, c = new Chess(), moves = classics.games.find((g) => g.id === id)!.moves;
  for (const m of moves.slice(0, to - 1)) c.move(m);
  expect(a.fen).toBe(c.fen());
  expect(a.me).toBe(c.turn());
  const last = c.history({ verbose: true }).at(-1)!, answer = c.move(moves[to - 1]);
  if (a.ghost) expect([a.ghost, a.on]).toEqual([last.from, last.to]);
  expect([answer.from, answer.to, ...task!.hint]).not.toContain(a.on);
});
