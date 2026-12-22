import { describe, expect, it } from 'vitest';
import type { OpportunityRow } from '@/lib/types';
import { TAGS } from '@/lib/analysis/tags';
import { readdirSync, readFileSync } from 'node:fs';
import { lately, tagGames, verbOf, worth, type SpotGame } from './spots';

const row = (gameId: string, ply: number, date: number, missed: boolean, x: Partial<OpportunityRow> = {}): OpportunityRow =>
  ({ gameId, ply, date, phase: 'middlegame', bad: missed, available: ['missed_fork'], missed: missed ? ['missed_fork'] : [], ...x });

describe('tagGames', () => {
  it('keeps one entry a game, oldest first, on its first miss', () => {
    const rows = [row('b', 10, 2, false), row('b', 30, 2, true), row('b', 40, 2, true), row('a', 7, 1, false), row('a', 5, 1, false),
      row('c', 3, 9, false, { undated: true }), row('d', 1, 3, false, { available: ['missed_pin'] })];
    expect(tagGames(rows, 'missed_fork')).toEqual([
      { id: 'c', ply: 3, date: 9, undated: true, missed: false }, { id: 'a', ply: 5, date: 1, missed: false }, { id: 'b', ply: 30, date: 2, missed: true }]);
  });
});

describe('lately', () => {
  const games = (s: string): SpotGame[] => [...s].map((c, i) => ({ id: `${i}`, ply: 1, date: i, missed: c === 'x' }));
  it('says nothing under ten games on each side', () => {
    expect(lately(games('x'.repeat(19))).v).toBe('few');
    expect(lately(games('x'.repeat(30)).map((g) => ({ ...g, undated: true as const }))).v).toBe('few');
  });
  it('calls a change only when it is clear', () => {
    expect(lately(games('xo'.repeat(15) + 'xooooxooox'))).toMatchObject({ v: 'same', now: { missed: 3, available: 10 }, before: { missed: 15, available: 30 } });
    expect(lately(games('xo'.repeat(15) + 'oooooooooo')).v).toBe('rarer');
    expect(lately(games('xooo'.repeat(5) + 'xxxxxxxxxo')).v).toBe('more');
  });
});

it('worth holds a small sample back', () => {
  expect(worth({ missed: 1, available: 1 })).toBeLessThan(worth({ missed: 20, available: 30 }));
  expect(worth({ missed: 0, available: 0 })).toBe(-1);
});

it('verbOf: only a chance is missed; a mistake happens, a situation goes wrong', () => {
  const by = (v: ReturnType<typeof verbOf>) => TAGS.filter((t) => verbOf(t) === v);
  expect(by('missed')).toEqual(['missed_fork', 'missed_pin', 'missed_skewer', 'missed_discovered', 'missed_mate', 'missed_capture', 'quiet_move_missed']);
  expect(by('happened')).toEqual(['hung_piece', 'allowed_tactic', 'opening_error', 'wrong_trade', 'allowed_counterplay', 'passive_piece']);
  expect(by('wrong')).toEqual(['back_rank', 'endgame_technique', 'conversion', 'defence', 'time_trouble', 'pawn_break']);
});

// a sentence that names a pattern takes its verb, or says nothing a hung piece could not say
describe.each([['en', /miss/i], ['ru', /упущ|упуска|пропу/i], ['de', /verpass|übersehen|übersieh|verfehlt/i], ['es', /fallad|se te pas|por alto/i]] as const)('sentences about any pattern: %s', (locale, miss) => {
  const m: Record<string, string> = Object.assign({}, ...readdirSync(`messages/${locale}`).map((f) => JSON.parse(readFileSync(`messages/${locale}/${f}`, 'utf8'))));
  const at = (...keys: string[]) => Object.entries(m).filter(([k]) => keys.some((x) => k === x || k.startsWith(`${x}_`)));
  it('says missed only for a chance', () => {
    expect(m['profile.verb.missed']).toMatch(miss);
    for (const v of ['happened', 'wrong']) expect(m[`profile.verb.${v}`]).not.toMatch(miss);
  });
  it('takes the verb', () => {
    const rows = at('profile.title.leak', 'profile.patterns.fact', 'profile.leaks.rate', 'today.spots.missed', 'plan.why.target');
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const [k, s] of rows) { expect(s, k).toContain('{verb}'); expect(s.replace(/\{\w+\}/g, ''), k).not.toMatch(miss); }
  });
  it('is neutral', () => {
    const rows = at('home.session.pattern', 'report.pattern.better', 'report.pattern.worse', 'report.patterns.lead', 'report.patterns.lead.month', 'report.patterns.noClear', 'shared.rates', 'shared.missed', 'shared.rate',
      'overview.spots.missed', 'profile.cross.missed', 'profile.spots.lead', 'profile.spots.key', 'profile.spots.last', 'profile.tactics.lead', 'profile.tactics.order', 'profile.leaks.per', ...['rarer', 'more', 'same'].map((x) => `profile.spots.now.${x}`), ...['fixed', 'holding', 'better', 'same', 'worse'].map((x) => `profile.spots.trained.${x}`));
    expect(rows.length).toBeGreaterThanOrEqual(25);
    for (const [k, s] of rows) expect(s.replace(/\{\w+\}/g, ''), k).not.toMatch(miss);
  });
});
