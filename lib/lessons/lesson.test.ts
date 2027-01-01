import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TAGS, TAG_DRILL, TAG_THEMES } from '@/lib/analysis/tags';
import type { Puzzle } from '@/lib/puzzles/data';
import type { MistakeRow } from '@/lib/types';
import { GROUPS, GUIDED, LESSONS, MIXED, MIXED_ON, SOURCE, STEPS, advance, begin, layOut, lessonFor, moveOn, onPattern, otherPattern, parseSaved, statusOf, stepName, stepsOf, type At, type Lesson, type Pos } from './lesson';

it('names the other pattern of a mixed position: a mate first, never the situation when a pattern explains it', () => {
  expect(otherPattern(['conversion', 'quiet_move_missed'])).toBe('quiet_move_missed'); // in the lesson on won positions
  expect(otherPattern(['hung_piece', 'missed_mate', 'allowed_tactic'])).toBe('missed_mate');
  expect(otherPattern(['endgame_technique', 'defence'])).toBe('endgame_technique');
  expect(otherPattern([])).toBeUndefined();
});

const at = (d: number) => new Date(2026, 10, d, 12).getTime();
const puzzle = (id: string): Puzzle => ({ id, fen: '6k1/5ppp/8/8/8/8/5PPP/4R1K1 b - - 0 1', moves: ['h7h6', 'e1e8'], rating: 1500, themes: ['fork'] });
const own = (id: string): Pos => ({ on: true, m: { id } as MistakeRow, solution: ['e1e8'] });
const fill = (id: string, on = true): Pos => ({ on, p: puzzle(id) });
const idOf = (p: Pos) => ('m' in p ? p.m.id : p.p.id);
const full = (strong = false): Lesson => ({ id: 'missed_fork', strong, ...layOut([own('a'), own('b'), ...'cdefg'.split('').map((x) => fill(x))], [fill('x', false), fill('y', false)], strong, () => 0),
  ...(!strong && { example: puzzle('ex') }), check: puzzle('ch') });
const walk = (l: Lesson) => { const out: At[] = []; for (let s: At | null = begin(l); s; s = advance(l, s)) out.push({ step: s.step, n: s.n }); return out.map((s) => `${s.step}${s.n}`); };

describe('a lesson\'s positions', () => {
  it('your own come first: one to try, three guided, then three of the pattern mixed with two others', () => {
    const l = full();
    expect(idOf(l.try!)).toBe('a');
    expect(l.guided.map(idOf)).toEqual(['b', 'c', 'd']);
    expect(l.guided).toHaveLength(GUIDED);
    expect(l.mixed.map(idOf).sort()).toEqual(['e', 'f', 'g', 'x', 'y']);
    expect(l.mixed).toHaveLength(MIXED);
    expect(l.mixed.filter((p) => p.on)).toHaveLength(MIXED_ON);
  });
  it('with few on the pattern, the guided ones give way so the mix keeps one', () => {
    const lay = (n: number) => layOut('abcdefg'.slice(0, n).split('').map((x) => own(x)), [fill('x', false), fill('y', false)], false, () => 0);
    const shape = (n: number) => { const l = lay(n); return [l.guided.length, l.mixed.filter((p) => p.on).length]; };
    expect([3, 4, 5, 6, 7].map(shape)).toEqual([[1, 1], [2, 1], [3, 1], [3, 2], [3, 3]]);
    expect(idOf(lay(3).try!)).toBe('a');
  });
  it('shuffles the mix, so the pattern is not where you expect it', () => {
    const mix = (rand: () => number) => layOut('abcdefg'.split('').map((x) => fill(x)), [fill('x', false), fill('y', false)], false, rand).mixed.map(idOf).join('');
    expect(mix(() => 0.99)).toBe('efgxy');
    expect(mix(() => 0)).not.toBe('efgxy');
  });
  it('knows which lesson a pattern has, and which puzzle themes are on it', () => {
    expect(lessonFor('missed_fork')).toBe('missed_fork');
    expect(lessonFor('missed_capture')).toBe('hung_piece');
    expect(lessonFor('missed_pin')).toBe('missed_pin');
    expect(lessonFor('back_rank')).toBe('back_rank');
    expect(lessonFor('conversion')).toBe('conversion');
    expect(lessonFor('time_trouble')).toBeUndefined();
    expect(onPattern('hung_piece', ['capturingDefender', 'short'])).toBe(true);
    expect(onPattern('defence', ['fork'])).toBe(false);
    expect(onPattern('missed_mate', ['backRankMate', 'mateIn2'])).toBe(true); // a back-rank mate is a mate: never "another pattern" there
    expect(onPattern('back_rank', ['mateIn2', 'short'])).toBe(false);
  });
  it('every pattern has a lesson but the opening and the clock: with puzzles on its themes, or from your own games alone', () => {
    // no themes: nothing fills the lesson up, so it is its own tag's mistakes, and its page (TAG_DRILL) gives more practice
    const ownOnly = LESSONS.filter((id) => !SOURCE[id].themes.length);
    expect(ownOnly).toEqual([...GROUPS.technique, ...GROUPS.positional]);
    for (const id of ownOnly) expect(SOURCE[id].tags, id).toEqual([id]);
    for (const id of ownOnly) expect(TAG_DRILL[id] && !TAG_THEMES[id].length, id).toBe(true);
    const none = TAGS.filter((t) => !lessonFor(t));
    expect(none).toEqual(['opening_error', 'time_trouble']);
    for (const t of none) expect(TAG_DRILL[t] && !TAG_THEMES[t].length, t).toBe(true);
    for (const t of TAGS) if (TAG_THEMES[t].length) expect(lessonFor(t), t).toBeDefined();
  });
  it('is listed once, in one group, and no lesson is its own "other pattern"', () => {
    expect(new Set(LESSONS).size).toBe(LESSONS.length);
    expect(Object.keys(GROUPS)).toEqual(['tactics', 'mate', 'defending', 'technique', 'positional']);
    expect(LESSONS).toHaveLength(16);
    const all = [...new Set(Object.values(TAG_THEMES).flat())];
    for (const id of LESSONS) {
      const others = all.filter((k) => !onPattern(id, [k]));
      expect(others.length, id).toBeGreaterThan(0);
      expect(others.some((k) => SOURCE[id].themes.includes(k)), id).toBe(false);
    }
  });
});

describe('the steps', () => {
  it('run in order: try, explain, example, three guided, five mixed, the check', () => {
    expect(walk(full())).toEqual(['try0', 'explain0', 'example0', 'guided0', 'guided1', 'guided2', 'mixed0', 'mixed1', 'mixed2', 'mixed3', 'mixed4', 'check0']);
  });
  it('a lesson from your own games alone shows no example step', () => {
    expect(stepsOf('missed_fork')).toEqual(STEPS);
    expect(stepsOf('wrong_trade')).toEqual(['try', 'explain', 'guided', 'mixed', 'check']);
    expect([stepName('wrong_trade', 'check'), stepName('missed_fork', 'check'), stepName('wrong_trade', 'mixed')]).toEqual(['end', 'check', 'mixed']);
  });
  it('strong already: straight to the mix, then the check', () => {
    const l = full(true);
    expect(l.try).toBeUndefined();
    expect(l.guided).toEqual([]);
    expect(l.mixed.map(idOf).sort()).toEqual(['a', 'b', 'c', 'x', 'y']);
    expect(walk(l)).toEqual(['mixed0', 'mixed1', 'mixed2', 'mixed3', 'mixed4', 'check0']);
  });
  it('skip a step that has nothing: no example loaded, fewer guided positions', () => {
    const l: Lesson = { ...full(), example: undefined, guided: [fill('g1')] };
    expect(walk(l).slice(0, 4)).toEqual(['try0', 'explain0', 'guided0', 'mixed0']);
  });
  it('the layout prerenders the same lessons', () => {
    const layout = readFileSync(new URL('../../app/[locale]/learn/[lesson]/layout.tsx', import.meta.url), 'utf8');
    expect(layout).toContain('LESSONS.map((lesson) => ({ lesson }))');
    expect(STEPS).toHaveLength(6);
  });
});

describe('a saved lesson', () => {
  const saved = (more: object) => JSON.stringify({ ...begin(full()), ...more });
  it('goes on where it stopped', () => {
    expect(parseSaved(saved({ step: 'guided', n: 1, found: { try: [false], guided: [true] } }), 'missed_fork', at(2))).toMatchObject({ step: 'guided', n: 1 });
  });
  it('moves past a position already answered, and ends when that was the last of the mix', () => {
    expect(parseSaved(saved({ step: 'guided', n: 1, found: { guided: [true, false] } }), 'missed_fork', at(2))).toMatchObject({ step: 'guided', n: 2 });
    expect(parseSaved(saved({ step: 'mixed', n: 4, found: { mixed: [true, true, false, true, true] } }), 'missed_fork', at(2))).toMatchObject({ step: 'check', n: 0, day: '2026-11-02' });
  });
  it('stays finished on later days too, so its result can be read again', () => {
    const done = JSON.stringify(moveOn({ ...begin(full()), step: 'mixed', n: 4 }, at(2)));
    expect(parseSaved(done, 'missed_fork', at(2))).toMatchObject({ step: 'check', day: '2026-11-02' });
    expect(parseSaved(done, 'missed_fork', at(3))).toMatchObject({ step: 'check', day: '2026-11-02' });
  });
  it('is no lesson when it is another lesson\'s, out of range or unreadable', () => {
    expect(parseSaved(saved({}), 'defence', at(2))).toBeNull();
    expect(parseSaved(saved({ step: 'guided', n: 7 }), 'missed_fork', at(2))).toBeNull();
    expect(parseSaved(saved({ step: 'nope' }), 'missed_fork', at(2))).toBeNull();
    expect(parseSaved(JSON.stringify({ ...begin(full()), lesson: { ...full(), mixed: [{}] } }), 'missed_fork', at(2))).toBeNull();
    // a puzzle with nothing to play after the opponent's move cannot be marked or solved
    expect(parseSaved(JSON.stringify({ ...begin(full()), lesson: { ...full(), mixed: [{ p: { moves: ['e2e4'] } }] } }), 'missed_fork', at(2))).toBeNull();
    expect(parseSaved(saved({ checkDue: 'soon' }), 'missed_fork', at(2))).toBeNull(); // a date that would not print
    for (const raw of [null, '', '{', '[]', '{"lesson":{"id":"missed_fork"}}']) expect(parseSaved(raw, 'missed_fork', at(2))).toBeNull();
  });
  it('kept before the other lessons came still loads: its lesson has the same name and shape', () => {
    const old = '{"lesson":{"id":"defence","strong":true,"guided":[],"mixed":[{"on":true,"p":{"id":"p1","fen":"x","moves":["a","b"],"rating":1500,"themes":["defensiveMove"]}}]},"step":"mixed","n":0,"found":{}}';
    expect(parseSaved(old, 'defence', at(2))).toMatchObject({ step: 'mixed', n: 0 });
    expect(parseSaved(old, 'allowed_tactic', at(2))).toBeNull();
  });
  it('shows on the Learn page: the step it is on, or finished with its check, on any later day too', () => {
    expect(statusOf(null, 'missed_fork', at(2))).toBeNull();
    expect(statusOf('{', 'missed_fork', at(2))).toBeNull();
    expect(statusOf(saved({}), 'missed_pin', at(2))).toBeNull();
    expect(statusOf(saved({ step: 'guided', n: 1, found: { guided: [true] } }), 'missed_fork', at(2))).toEqual({ step: 'guided' });
    expect(statusOf(saved({ step: 'try', n: 0, found: { try: [true] } }), 'missed_fork', at(2))).toEqual({ step: 'explain' }); // past the answered position, as the lesson opens
    const done = JSON.stringify({ ...moveOn({ ...begin(full()), step: 'mixed', n: 4 }, at(2)), checkDue: at(9) });
    expect(statusOf(done, 'missed_fork', at(2))).toEqual({ step: 'check', checkDue: at(9) });
    expect(statusOf(done, 'missed_fork', at(20))).toEqual({ step: 'check', checkDue: at(9) });
    expect(statusOf(saved({ step: 'mixed', n: 4, found: { mixed: [true, true, false, true, true] } }), 'missed_fork', at(2))).toEqual({ step: 'check', checkDue: undefined });
  });
});
