import { describe, expect, it } from 'vitest';
import { reached } from '@/lib/count';
import { SESSION_SIZE } from '@/lib/session';
import about from '@/messages/en/about.json';

const at = (day: number, hour = 12) => new Date(2026, 2, 25 + day, hour).getTime(); // across the clock change
const first = at(0, 23);

describe('reached', () => {
  it('a first session once, at its last puzzle', () => {
    expect([SESSION_SIZE - 1, SESSION_SIZE, SESSION_SIZE + 1].map((n) => reached(n, first, first, first))).toEqual([[], ['session'], []]);
  });
  it('one return in the first week, by calendar day, and one in the second', () => {
    expect(reached(3, first, first, at(1, 0))).toEqual(['back']);
    expect(reached(4, first, at(1), at(1, 13))).toEqual([]);
    expect(reached(5, first, at(1), at(6))).toEqual([]);
    expect(reached(6, first, at(6), at(7))).toEqual(['week2']);
    expect(reached(7, first, at(7), at(13))).toEqual([]);
    expect(reached(2, first, first, at(9))).toEqual(['week2']); // no return in the first week
    expect(reached(2, first, first, at(14))).toEqual([]);
  });
});

it('the About page names the size of a session', () => expect(about['about.where.counts.what']).toContain(`first ${SESSION_SIZE} puzzles`));
