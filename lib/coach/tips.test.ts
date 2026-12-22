import { describe, expect, it } from 'vitest';
import { MESSAGES } from '@/lib/i18n/messages';
import { TAGS } from '@/lib/analysis/tags';
import { pickTip, TAG_TIP, TIPS } from './tips';

describe('coach tips', () => {
  it('pickTip is stable for a day and steps through the list in order, wrapping', () => {
    const day = 20_407;
    expect(pickTip('puzzles', 'new', day)).toBe(pickTip('puzzles', 'new', day));
    const list = TIPS.puzzles.new;
    const seen = Array.from({ length: list.length + 1 }, (_, s) => pickTip('puzzles', 'new', day, s));
    expect(new Set(seen.slice(0, list.length)).size).toBe(list.length);
    expect(seen[list.length]).toBe(seen[0]);
    expect(list.indexOf(seen[1])).toBe((list.indexOf(seen[0]) + 1) % list.length);
    expect(pickTip('puzzles', 'new', day + 1)).toBe(seen[1]);
  });
  it('every list has 4 or more tips and every key exists in every locale', () => {
    const keys = [...Object.values(TIPS).flatMap((byLevel) => Object.values(byLevel).flatMap((l) => { expect(l.length).toBeGreaterThanOrEqual(4); return l; })),
      ...TAGS.map((t) => TAG_TIP[t]), 'coach.label', 'coach.another', 'coach.fix'];
    expect(keys.length).toBe(132 + 19 + 3);
    for (const l of ['en', 'ru', 'de', 'es'] as const)
      for (const k of keys) expect(MESSAGES[l][k], `${l} ${k}`).toBeTruthy();
  });
});
