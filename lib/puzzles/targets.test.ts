import { describe, expect, it } from 'vitest';
import { TAGS, TAG_DRILL, TAG_THEMES, type Tag } from '@/lib/analysis/tags';
import { gameRates, leaks, measured } from '@/lib/rates';
import type { OpportunityRow } from '@/lib/types';
import { forTag, targetThemes, trainHref } from './targets';

// an id in the measurement half (`m`), else the selection half (lib/rates.ts measured)
const inHalf = (id: string, m: boolean) => { let s = id; for (let k = 0; measured(s) !== m; k++) s = `${id}~${k}`; return s; };
// one chance in each of `games` games, missed in the first `missed`; `perGame` chances in each game, all missed in a
// missed game's first. Games of the selection half, which the targets rank on, unless `m`
const rows = (tag: Tag, missed: number, games: number, perGame = 1, m = false): OpportunityRow[] =>
  Array.from({ length: games * perGame }, (_, i) => {
    const g = Math.floor(i / perGame), miss = g < missed && i % perGame === 0;
    return { gameId: inHalf(`${tag}${g}`, m), ply: i, date: 0, phase: 'middlegame', bad: miss, available: [tag], missed: miss ? [tag] : [] };
  });

describe('targetThemes', () => {
  it('ranks per game: a hung-piece leak in half the games beats a situational pattern missed in fewer', () => {
    // hung piece: a chance on every move (40 a game), missed once in 9 of 18 games, about 1% per move.
    // conversion: one chance a game in 12 games, missed in 3: 25% either way. Per move it would rank first.
    const r = [...rows('hung_piece', 9, 18, 40), ...rows('conversion', 3, 12)];
    expect(gameRates(r).hung_piece).toEqual({ missed: 9, available: 18 });
    expect(leaks(gameRates(r), 10)).toEqual(['hung_piece', 'conversion']);
    expect(targetThemes(r).tags).toEqual(['hung_piece', 'conversion']);
  });
  it('W10: ranks by misses per 10 games, not by miss share: 25 of 80 games outranks 4 of 10', () => {
    const r = [...rows('missed_fork', 4, 10), ...rows('missed_pin', 25, 80)];
    expect(targetThemes(r).tags).toEqual(['missed_pin', 'missed_fork']);
    expect(leaks(gameRates([...rows('missed_fork', 4, 10), ...rows('missed_pin', 4, 40)]), 10)).toEqual(['missed_fork', 'missed_pin']); // equal misses: by share
  });
  it('ranks tags with a chance in >= 10 games and >= 1 miss by misses', () => {
    const r = [...rows('hung_piece', 1, 13), ...rows('missed_fork', 3, 12), ...rows('missed_pin', 2, 5)];
    expect(targetThemes(r)).toEqual({ tags: ['missed_fork', 'hung_piece'], themes: ['fork'] }); // hung_piece: its own drill
  });
  it('keeps the top 3; time trouble has a drill now, the clock', () => {
    const r = [...rows('time_trouble', 9, 10), ...rows('missed_mate', 5, 10), ...rows('missed_capture', 4, 10),
      ...rows('hung_piece', 3, 10), ...rows('missed_fork', 1, 10)];
    expect(targetThemes(r)).toEqual({ tags: ['time_trouble', 'missed_mate', 'missed_capture'], themes: ['mateIn1', 'mateIn2', 'mateIn3', 'hangingPiece', 'capturingDefender'] });
  });
  it('keeps one pattern with puzzles: with three worst ones trained elsewhere, the third gives way', () => {
    // four patterns over the same ten games
    const r = [...rows('time_trouble', 9, 10), ...rows('hung_piece', 8, 10), ...rows('defence', 7, 10), ...rows('missed_pin', 1, 10)].map((o) => ({ ...o, gameId: inHalf(`g${o.ply}`, false) }));
    expect(targetThemes(r)).toEqual({ tags: ['time_trouble', 'hung_piece', 'missed_pin'], themes: ['pin'] });
  });
  it("puts a running season's patterns first and leaves out the fixed ones", () => {
    const r = [...rows('missed_fork', 9, 10), ...rows('missed_pin', 5, 10), ...rows('back_rank', 3, 10), ...rows('missed_mate', 2, 10)];
    expect(targetThemes(r, { season: ['missed_mate'], fixed: ['missed_fork'] }).tags).toEqual(['missed_mate', 'missed_pin', 'back_rank']);
  });
  it('ranks on the latest games: a weakness from long ago gives way to one from now', () => {
    const old = rows('missed_fork', 20, 20), now = rows('missed_pin', 5, 30).map((o) => ({ ...o, date: 9 }));
    expect(targetThemes([...old, ...now]).tags).toEqual(['missed_pin']);
  });
  it('gives empty arrays with no qualifying rows', () => {
    expect(targetThemes([])).toEqual({ tags: [], themes: [] });
    expect(targetThemes(rows('missed_fork', 0, 20))).toEqual({ tags: [], themes: [] });
    expect(targetThemes(rows('missed_fork', 3, 1, 12))).toEqual({ tags: [], themes: [] }); // 12 chances, one game
  });
  it('V1: ranks on the selection half only: misses in the measurement half pick nothing', () => {
    // the pin is missed in all 20 of its measurement-half games: they are kept to judge the training, not to pick it
    const r = [...rows('missed_fork', 3, 12), ...rows('missed_pin', 20, 20, 1, true), ...rows('missed_pin', 1, 12)];
    expect(targetThemes(r).tags).toEqual(['missed_fork', 'missed_pin']);
    expect(targetThemes(rows('missed_pin', 20, 20, 1, true)).tags).toEqual([]);
  });
  it('V2: never targets a provisional positional pattern, however often missed', () => {
    const r = [...rows('wrong_trade', 10, 10), ...rows('passive_piece', 9, 10), ...rows('missed_fork', 1, 10)];
    expect(targetThemes(r).tags).toEqual(['missed_fork']);
    expect(leaks(gameRates(r), 10)).toEqual(['missed_fork']);
  });
});

describe('drill sources', () => {
  it('gives each pattern one source: themes or a drill, and no theme to two patterns', () => {
    for (const t of TAGS) expect(TAG_THEMES[t].length > 0 && TAG_DRILL[t] !== undefined).toBe(false);
    const themes = TAGS.flatMap((t) => TAG_THEMES[t]);
    expect(new Set(themes).size).toBe(themes.length);
  });
  it('links a pattern to its drill, else its theme puzzles', () => {
    expect(trainHref('conversion')).toBe('/puzzles/playout?for=conversion');
    expect(trainHref('endgame_technique')).toBe('/puzzles/endgames?for=endgame_technique');
    expect(trainHref('defence')).toBe('/puzzles/defence?for=defence');
    expect(trainHref('missed_fork')).toBe('/puzzles/theme?theme=fork&for=missed_fork');
    expect(trainHref('time_trouble')).toBe('/puzzles/clock?for=time_trouble');
    expect(trainHref('opening_error')).toBe('/puzzles/repertoire?for=opening_error');
    expect(forTag('opening_error')).toBe('opening_error');
    expect(forTag('nope')).toBeUndefined();
  });
});
