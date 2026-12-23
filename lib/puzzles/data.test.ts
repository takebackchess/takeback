import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type T = [string, string, string, number, string, string];
const tuple = (id: string, rating = 1500): T => [id, '8/8/8/8/8/8/8/K6k b - - 0 1', 'h1g1 a1a2', rating, 'fork mate', 'game/x/black#1'];

function stub(files: Record<string, unknown>) {
  const f = vi.fn(async (url: string) => (url in files ? { ok: true, json: async () => files[url] } : { ok: false, status: 404 }));
  vi.stubGlobal('fetch', f);
  return f;
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe('puzzle data', () => {
  it('decodes tuples', async () => {
    const { decode } = await import('./data');
    expect(decode(tuple('a'))).toEqual({ id: 'a', fen: '8/8/8/8/8/8/8/K6k b - - 0 1', moves: ['h1g1', 'a1a2'], rating: 1500, themes: ['fork', 'mate'], game: 'game/x/black#1' });
  });

  it('nearestBands sorts by distance, lower first on tie', async () => {
    const { nearestBands } = await import('./data');
    expect(nearestBands([600, 800, 1500], 1450)).toEqual([1500, 800, 600]);
    expect(nearestBands([1300, 1500], 1400)).toEqual([1300, 1500]);
  });

  it('pickPuzzle skips excluded ids and falls back to the next band', async () => {
    stub({
      '/puzzles/index.json': { shards: { fork: { '1500': 2, '1400': 1 } } },
      '/puzzles/fork/1500.json': [tuple('a'), tuple('b')],
      '/puzzles/fork/1400.json': [tuple('c', 1400)],
    });
    const { pickPuzzle } = await import('./data');
    expect((await pickPuzzle(['fork'], 1500, new Set(['a'])))?.id).toBe('b');
    expect((await pickPuzzle(['fork'], 1500, new Set(['a', 'b'])))?.id).toBe('c');
    expect(await pickPuzzle(['fork'], 1500, new Set(['a', 'b', 'c']))).toBeNull();
  });

  it('pickPuzzle takes the nearest band that loads when one does not (offline), and says so when none does', async () => {
    const index = { shards: { fork: { '1500': 1, '1600': 1 } } };
    stub({ '/puzzles/index.json': index, '/puzzles/fork/1600.json': [tuple('d', 1600)] });
    expect((await (await import('./data')).pickPuzzle(['fork'], 1500, new Set()))?.id).toBe('d');
    vi.resetModules();
    stub({ '/puzzles/index.json': index });
    await expect((await import('./data')).pickPuzzle(['fork'], 1500, new Set())).rejects.toThrow();
  });

  it('pickPuzzle prefers lines of minMoves of your moves, else any length in the band', async () => {
    const long: T = ['l', '8/8/8/8/8/8/8/K6k b - - 0 1', 'h1g1 a1a2 g1h1 a2a1', 1500, '', ''];
    stub({
      '/puzzles/index.json': { shards: { fork: { '1500': 3 } } },
      '/puzzles/fork/1500.json': [tuple('a'), tuple('b'), long],
    });
    const { pickPuzzle } = await import('./data');
    for (const r of [0, 0.4, 0.99]) expect((await pickPuzzle(['fork'], 1500, new Set(), 2, () => r))?.id).toBe('l');
    expect((await pickPuzzle(['fork'], 1500, new Set(['l']), 2, () => 0))?.id).toBe('a');
  });

  it('tries other keys and returns null when no key is indexed', async () => {
    stub({
      '/puzzles/index.json': { shards: { pin: { '1500': 1 } } },
      '/puzzles/pin/1500.json': [tuple('p')],
    });
    const { pickPuzzle } = await import('./data');
    expect((await pickPuzzle(['fork', 'pin'], 1500, new Set()))?.id).toBe('p');
    expect(await pickPuzzle(['fork'], 1500, new Set())).toBeNull();
  });

  it('rejects with PuzzleLoadError on network error or non-OK', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('down'); }));
    const { loadIndex, PuzzleLoadError } = await import('./data');
    await expect(loadIndex()).rejects.toBeInstanceOf(PuzzleLoadError);
    stub({});
    vi.resetModules();
    const m = await import('./data');
    await expect(m.loadShard('fork', 1500)).rejects.toBeInstanceOf(m.PuzzleLoadError);
  });

  it('wraps parse and format failures, and does not cache failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => { throw new SyntaxError('bad'); } })));
    const m = await import('./data');
    await expect(m.loadShard('fork', 1500)).rejects.toBeInstanceOf(m.PuzzleLoadError);
    stub({ '/puzzles/index.json': {} });
    await expect(m.loadIndex()).rejects.toBeInstanceOf(m.PuzzleLoadError);
    stub({ '/puzzles/index.json': { shards: { a: { '1500': 1 } } }, '/puzzles/fork/1500.json': [tuple('z')] });
    expect((await m.loadShard('fork', 1500))[0].id).toBe('z');
    expect(await m.loadIndex()).toEqual({ a: { '1500': 1 } });
  });

  it('a failed shard load also evicts the cached index, so a retry re-reads it', async () => {
    const f = stub({ '/puzzles/index.json': { shards: { fork: { '1500': 1 } } } });
    const m = await import('./data');
    await expect(m.pickPuzzle(['fork'], 1500, new Set())).rejects.toBeInstanceOf(m.PuzzleLoadError);
    await m.loadIndex();
    expect(f.mock.calls.filter(([u]) => u === '/puzzles/index.json')).toHaveLength(2);
  });
});
