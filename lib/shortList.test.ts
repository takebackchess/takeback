import { describe, expect, it } from 'vitest';
import type { Tag } from './analysis/tags';
import type { OpportunityRow } from './types';
import { shortList } from './shortList';

const rows = (tag: Tag, games: number, missed: number) => Array.from({ length: games }, (_, i) => ({
  gameId: `g${i}`, ply: 10, date: -i, bad: i < missed, available: [tag], missed: i < missed ? [tag] : [],
} as unknown as OpportunityRow));

describe('shortList', () => {
  it('puts what happens most often first and counts it out of ten', () => {
    const list = shortList([...rows('hung_piece', 40, 12), ...rows('missed_fork', 40, 20)]);
    expect(list.map((r) => r.tag)).toEqual(['missed_fork', 'hung_piece']);
    expect(list.map((r) => r.n)).toEqual([5, 3]);
    expect(list[0].rate).toMatchObject({ missed: 20, available: 40 });
  });
  it('keeps five at most, and none without games', () => {
    const tags: Tag[] = ['hung_piece', 'missed_fork', 'missed_pin', 'missed_mate', 'back_rank', 'missed_capture', 'allowed_tactic'];
    expect(shortList(tags.flatMap((t, i) => rows(t, 40, 30 - i)))).toHaveLength(5);
    expect(shortList([])).toEqual([]);
  });
});
