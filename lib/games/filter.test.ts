import { describe, expect, it } from 'vitest';
import { filterGames, filterQuery, formatResult, groupRows, newestFirst, outcome, PAGE, parseFilter, tagValue } from './filter';
import type { GameRow } from '@/lib/types';

const game = (id: string, p: Partial<GameRow>): GameRow => ({ id, source: 'pgn', white: 'a', black: 'b', userColor: 'white',
  result: '1-0', date: 0, pgn: '', importedAt: 0, analysis: 'done', ...p });
const rows = [
  { g: game('w-win-blitz', { speed: 'blitz' }), opening: 'Sicilian Defense' },
  { g: game('b-loss-rapid', { userColor: 'black', result: '1-0', speed: 'rapid' }), opening: 'French Defense' },
  { g: game('b-win-daily', { userColor: 'black', result: '0-1', speed: 'daily' }), opening: 'French Defense' },
  { g: game('draw-ultra', { result: '1/2-1/2', speed: 'ultraBullet' }) },
  { g: game('unfinished-pgn', { result: '*' }) },
];
const ids = (f: Parameters<typeof filterGames>[1]) => filterGames(rows, f).map((r) => r.g.id);

describe('groupRows', () => {
  // newest first: 90 blitz, then blitz and rapid in turns
  const list = Array.from({ length: 250 }, (_, i) => ({ g: game(`${i}`, { source: 'lichess', speed: i > 90 && i % 2 ? 'rapid' : 'blitz' }) }));
  it('draws the newest rows of the whole list, each group knowing all of its own', () => {
    const [blitz, rapid, ...none] = groupRows(list);
    expect(none).toEqual([]);
    expect([blitz.group, rapid.group]).toEqual(['blitz', 'rapid']);
    expect(blitz.drawn.length + rapid.drawn.length).toBe(PAGE);
    expect(blitz.all.length + rapid.all.length).toBe(250);
    expect(rapid.drawn).toEqual(rapid.all.slice(0, rapid.drawn.length));
  });
  it('adds what was asked for to that group only, and keeps a group whose games are all older', () => {
    const [before] = groupRows(list), [blitz, rapid] = groupRows(list, { blitz: 20 });
    expect(blitz.drawn.length).toBe(before.drawn.length + 20);
    expect(rapid.drawn.length).toBe(groupRows(list)[1].drawn.length);
    const old = groupRows([...list, { g: game('old', { source: 'lichess', speed: 'classical' }) }]);
    expect(old.at(-1)).toMatchObject({ group: 'classical', drawn: [] });
    expect(old.at(-1)!.all).toHaveLength(1);
  });
});

describe('filterGames', () => {
  it('keeps everything with no filter', () => expect(ids({})).toHaveLength(5));
  it('reads the result from your side', () => {
    expect(outcome(rows[1].g)).toBe('loss');
    expect(outcome(rows[2].g)).toBe('win');
    expect(outcome(rows[4].g)).toBeUndefined();
    expect(ids({ result: 'win' })).toEqual(['w-win-blitz', 'b-win-daily']);
  });
  it('maps ultraBullet and daily onto the house speeds', () => {
    expect(ids({ speed: 'bullet' })).toEqual(['draw-ultra']);
    expect(ids({ speed: 'correspondence' })).toEqual(['b-win-daily']);
  });
  it('combines filters', () => {
    expect(ids({ speed: 'rapid', color: 'black', result: 'loss' })).toEqual(['b-loss-rapid']);
    expect(ids({ color: 'black', opening: 'French Defense', result: 'draw' })).toEqual([]);
  });
  it('keeps the games of one middlegame structure and side', () => {
    const list = [{ g: game('iqp', { structure: { kind: 'iqp', who: 'mine', mistakes: 0 } }) }, { g: game('none', { structure: null }) }, { g: game('old', {}) }];
    expect(filterGames(list, { structure: 'iqp.mine' }).map((r) => r.g.id)).toEqual(['iqp']);
    expect(parseFilter(new URLSearchParams('structure=iqp.mine')).structure).toBe('iqp.mine');
  });
  it('V21: filters by event; games without one, or with no text in it (synced), are left out', () => {
    const list = [{ g: game('open', { event: 'Riverbend Open' }) }, { g: game('none', {}) }, { g: game('odd', { event: 7 as unknown as string }) }];
    expect(filterGames(list, { event: 'Riverbend Open' }).map((r) => r.g.id)).toEqual(['open']);
    expect(parseFilter(new URLSearchParams('event=Riverbend+Open')).event).toBe('Riverbend Open');
    expect([tagValue(' x '), tagValue('?'), tagValue('-'), tagValue(7)]).toEqual(['x', undefined, undefined, undefined]);
  });
});

describe('the URL query', () => {
  it('round-trips and drops unknown values', () => {
    const f = { speed: 'rapid', color: 'black', result: 'loss', opening: 'French Defense' } as const;
    expect(parseFilter(new URLSearchParams(filterQuery(f)))).toEqual(f);
    expect(parseFilter(new URLSearchParams('speed=hyper&color=red&result=x'))).toEqual({});
    expect(filterQuery({})).toBe('');
  });
});

describe('formatResult', () => {
  it('prints results with an en dash and a half sign', () => {
    expect(['1-0', '0-1', '1/2-1/2', '*'].map(formatResult)).toEqual(['1–0', '0–1', '½–½', '*']);
  });
});

describe('newestFirst', () => {
  it('puts newer days first and, within a day, the later round first', () => {
    const day = (id: string, date: number, round?: string) => ({ g: game(id, { date, round }) });
    const list = [day('r1', 1, '1'), day('r9', 1, '9'), day('older', 0, '5'), day('r10', 1, '10'), day('none', 1), day('r3.2', 1, '3.2'), day('r3.1', 1, '3.1'), day('newer', 2, '1')];
    expect(newestFirst(list).map((r) => r.g.id)).toEqual(['newer', 'r10', 'r9', 'r3.2', 'r3.1', 'r1', 'none', 'older']);
  });
});

describe('gameGroup', () => {
  it('puts online games under their speed and PGN files under imported', async () => {
    const { gameGroup } = await import('./filter');
    expect(gameGroup({ source: 'lichess', speed: 'blitz' })).toBe('blitz');
    expect(gameGroup({ source: 'chesscom', speed: 'daily' })).toBe('correspondence');
    expect(gameGroup({ source: 'chesscom', timeControl: '600' })).toBe('rapid');
    expect(gameGroup({ source: 'lichess' })).toBe('other');
    expect(gameGroup({ source: 'pgn', timeControl: '5400+30' })).toBe('imported');
    expect(gameGroup({ source: 'pgn', event: 'Game against a bot' })).toBe('bot');
  });
});
