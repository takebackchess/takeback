import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import en from '@/messages/en/puzzles.json';
import { SYLLABUS } from './syllabus';
import { trivialWin, validStart } from './rules';
import fixture from './syllabus.fixture.json';

// Written by scripts/verify-endgames.mjs from the Lichess tablebase; rerun it after changing the syllabus.
const TB = fixture as Record<string, { fen: string; category: string; good: string[]; line: number | null }>;
const msgs = en as Record<string, string>;

describe('endgame syllabus', () => {
  it('has 80 to 110 positions with distinct ids', () => {
    expect(SYLLABUS.length).toBeGreaterThanOrEqual(80);
    expect(SYLLABUS.length).toBeLessThanOrEqual(110);
    expect(new Set(SYLLABUS.map((p) => p.id)).size).toBe(SYLLABUS.length);
  });

  it.each(SYLLABUS)('$id is a legal start with at most 7 men', (p) => {
    expect(validStart(p.fen)).toBe(true);
    expect(new Chess(p.fen).board().flat().filter(Boolean).length).toBeLessThanOrEqual(7);
    expect(trivialWin(p.fen, p.fen.split(' ')[1] as 'w' | 'b')).toBe(false); // there is something to play for
  });

  it.each(SYLLABUS)('$id has the goal the tablebase gives, a move that keeps it, and room to finish', (p) => {
    const tb = TB[p.id];
    expect(tb?.fen).toBe(p.fen);
    expect(tb.category).toBe(p.goal);
    expect(tb.good.length).toBeGreaterThan(0);
    if (p.goal === 'win') expect(p.limit).toBeGreaterThanOrEqual(tb.line! + 4);
    else expect(p.limit).toBeGreaterThan(0);
  });

  it('the fixture covers exactly the syllabus', () => {
    expect(Object.keys(TB).sort()).toEqual(SYLLABUS.map((p) => p.id).sort());
  });

  it('every type and idea has English text', () => {
    for (const p of SYLLABUS) {
      expect(msgs[`puzzles.endgames.type.${p.type}`], p.type).toBeTruthy();
      expect(msgs[`puzzles.endgames.idea.${p.idea}`], p.idea).toBeTruthy();
    }
  });
});
