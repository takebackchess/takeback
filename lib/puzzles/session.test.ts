import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { createSession, toSessionStart } from './session';
import { themeLabel } from './themes';
import { MESSAGES } from '@/lib/i18n/messages';
import { createT } from '@/lib/i18n/t';

const legal = (fen: string, uci: string) =>
  !!new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

describe('session', () => {
  const FEN = '6k1/5ppp/8/3p4/8/8/8/RR4K1 w - - 0 1';
  it('mate in two: wrong, correct with reply, solved', () => {
    const sol = ['b1b7', 'd5d4', 'a1a8'];
    const c = new Chess(FEN);
    for (const m of sol) { expect(legal(c.fen(), m)).toBe(true); c.move({ from: m.slice(0, 2), to: m.slice(2, 4) }); }
    expect(c.isCheckmate()).toBe(true);
    const s = createSession(FEN, sol);
    expect(s.next()).toBe('b1b7');
    expect(s.play('Ra2')).toEqual({ kind: 'wrong' });
    expect(s.play('zzz')).toEqual({ kind: 'wrong' });
    expect(s.fen()).toBe(FEN);
    expect(s.play('Rb7')).toEqual({ kind: 'correct', reply: 'd5d4' });
    expect(s.solutionLeft()).toEqual(['a1a8']);
    expect(s.play('a1a8')).toEqual({ kind: 'solved' });
  });

  it('alternative mate on the last move counts', () => {
    const FEN1 = '6k1/5ppp/8/8/8/8/8/RR4K1 w - - 0 1';
    const c = new Chess(FEN1);
    c.move('Rb8');
    expect(c.isCheckmate()).toBe(true);
    expect(createSession(FEN1, ['a1a8']).play('b1b8')).toEqual({ kind: 'solved' });
    expect(createSession(FEN1, ['a1a8']).play('Ra2')).toEqual({ kind: 'wrong' });
  });

  it('promotion must match the piece', () => {
    const FEN2 = '8/4P3/8/8/8/8/k7/4K3 w - - 0 1';
    expect(legal(FEN2, 'e7e8n')).toBe(true);
    expect(createSession(FEN2, ['e7e8n']).play('e8=N')).toEqual({ kind: 'solved' });
    expect(createSession(FEN2, ['e7e8n']).play('e7e8n')).toEqual({ kind: 'solved' });
    expect(createSession(FEN2, ['e7e8n']).play('e7e8q')).toEqual({ kind: 'wrong' });
  });

  it('toSessionStart applies the opponent opening move', () => {
    const start = new Chess().fen();
    const st = toSessionStart({ id: 'x', fen: start, moves: ['e2e4', 'e7e5', 'g1f3'], rating: 1500, themes: [] });
    expect(st.before).toBe(start);
    expect(st.opening).toBe('e2e4');
    expect(st.solution).toEqual(['e7e5', 'g1f3']);
    const c = new Chess(start); c.move('e4');
    expect(st.fen).toBe(c.fen());
  });
});

describe('themeLabel', () => {
  it('splits camelCase and digits', () => {
    expect(themeLabel('discoveredAttack')).toBe('Discovered attack');
    expect(themeLabel('mateIn2')).toBe('Mate in 2');
    expect(themeLabel('fork')).toBe('Fork');
    expect(themeLabel('backRankMate')).toBe('Back rank mate');
  });
  it('uses the translated label, and the English one matches the derived label', () => {
    expect(themeLabel('fork', createT('ru', MESSAGES.ru, MESSAGES.en))).toBe('Вилка');
    expect(themeLabel('noSuchTheme', createT('ru', MESSAGES.ru, MESSAGES.en))).toBe('No such theme');
    const en = createT('en', MESSAGES.en);
    const written = new Set(['attackingF2F7', 'morphysMate', 'pillsburysMate']); // derived, "Attacking f 2f 7" reads badly and "Morphys" lacks its apostrophe
    expect(themeLabel('attackingF2F7', en)).toBe('Attacking f2/f7');
    for (const k of Object.keys(MESSAGES.en).filter((x) => x.startsWith('puzzles.theme.'))) {
      const key = k.slice('puzzles.theme.'.length);
      if (written.has(key)) continue;
      expect(themeLabel(key, en)).toBe(themeLabel(key));
    }
  });
});
