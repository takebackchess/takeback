import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import type { GameRow } from '@/lib/types';
import { fetchLichess, importLichess, importChesscom, importPgnText, LONG_GAME_MS, MAX_BATCH, MAX_MONTHS } from '@/lib/import/fetch';
import { dateRange } from '@/lib/games';
import { lichessToGame } from '@/lib/import/map';
import { MESSAGES } from '@/lib/i18n/messages';
import { createT } from '@/lib/i18n/t';

const en = createT('en', MESSAGES.en);

const nd = readFileSync('e2e/fixtures/lichess-games.ndjson', 'utf8');
const user = JSON.parse(nd.split(/\r?\n/)[0]).players.white.user.name as string;

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('importLichess', () => {
  it('429 waits 60 s, retries, adds games; re-import passes since', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] }); // fake-indexeddb needs real setImmediate
    const f = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 429 }))
      .mockResolvedValueOnce(new Response(nd, { status: 200 }))
      .mockImplementation(async () => new Response('', { status: 200 }));
    vi.stubGlobal('fetch', f);
    const status: string[] = [];
    const p = importLichess({ username: user }, (s) => status.push(s), en);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toEqual({ added: 2, skipped: 0, invalid: 0, calibrated: { level: 'strong', rating: 3177 } }); // the fixture's player is rated 3177
    expect(status).toContain('Rate limited, retrying in 60 s');

    await importLichess({ username: user }, () => {}, en);
    const latest = Math.max(...(await db.games.toArray()).map((g) => g.date));
    // the main request starts after the latest stored game; only a correspondence request looks back
    expect(String(f.mock.calls[2][0])).toContain(`since=${latest + 1}`);
    expect(String(f.mock.calls[2][0])).not.toContain('perfType');
    expect(String(f.mock.calls[3][0])).toContain(`perfType=correspondence&since=${latest + 1 - LONG_GAME_MS}`);
    expect(f).toHaveBeenCalledTimes(4);
  });
  it('re-import looks back for a long game created before the latest stored one; stored games are not counted', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(nd, { status: 200 })));
    await importLichess({ username: user }, () => {}, en);
    const latest = Math.max(...(await db.games.toArray()).map((g) => g.date));
    const first = JSON.parse(nd.split(/\r?\n/)[0]);
    const corr = JSON.stringify({ ...first, id: 'corr0001', createdAt: latest - 10 * 86_400_000 }); // finished since
    vi.stubGlobal('fetch', vi.fn(async () => new Response(`${nd.trim()}\n${corr}\n`, { status: 200 })));
    expect(await importLichess({ username: user }, () => {}, en)).toMatchObject({ added: 1, skipped: 0, invalid: 0, since: latest });
    expect(await db.games.count()).toBe(3);
    expect((await db.games.get('lichess:corr0001'))!.date).toBe(latest - 10 * 86_400_000);
  });
  it('gets everything played since the last import, in batches, whatever the maximum asked for', async () => {
    await db.games.clear();
    const first = JSON.parse(nd.split(/\r?\n/)[0]);
    const all = Array.from({ length: 2 * MAX_BATCH + 5 }, (_, i) => ({ ...first, pgn: '1. e4 e5 1-0', id: `n${i}`, createdAt: 1_000_000 + i })).reverse(); // newest first
    await db.games.add({ ...lichessToGame(first, user, 0), id: 'lichess:old', date: 999_999 });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const q = new URL(url, 'http://x').searchParams;
      if (q.get('perfType')) return new Response('');
      const [since, until, max] = [Number(q.get('since')), Number(q.get('until') ?? Infinity), Number(q.get('max'))];
      return new Response(all.filter((g) => g.createdAt >= since && g.createdAt <= until).slice(0, max).map((g) => JSON.stringify(g)).join('\n'));
    }));
    expect(await importLichess({ username: user, max: 50 }, () => {}, en)).toMatchObject({ added: all.length, skipped: 0 });
    expect(await dateRange('lichess', user.toUpperCase())).toEqual({ oldest: 999_999, latest: all[0].createdAt });
    expect(await dateRange('lichess', 'someone')).toEqual({});
  });
  // a player's games on Lichess, answered as the site does: filtered, newest first, `max` at most
  const site = (n: number, change: (i: number) => object) => {
    const first = JSON.parse(nd.split(/\r?\n/)[0]);
    const all = Array.from({ length: n }, (_, i) => ({ ...first, pgn: '1. e4 e5 1-0', id: `n${i}`, createdAt: 1_000_000 + i, ...change(i) })).reverse();
    const f = vi.fn(async (url: string) => {
      const q = new URL(url, 'http://x').searchParams;
      const [since, until, max] = [Number(q.get('since') ?? 0), Number(q.get('until') ?? Infinity), Number(q.get('max') ?? 50)];
      return new Response(all.filter((g) => g.createdAt >= since && g.createdAt <= until && (!q.get('perfType') || g.speed === q.get('perfType')))
        .slice(0, max).map((g) => JSON.stringify(g)).join('\n'));
    });
    vi.stubGlobal('fetch', f);
    return f;
  };
  const older = (o = {}) => importLichess({ username: user, older: true, ...o }, () => {}, en);

  it('a run of variants longer than a batch stops neither the import of new games nor going back', async () => {
    const variant = (i: number) => (i >= 100 && i < 100 + MAX_BATCH + 50 ? { variant: 'atomic' } : {});
    site(500, variant);
    await db.games.add({ ...lichessToGame(JSON.parse(nd.split(/\r?\n/)[0]), user, 0), id: 'lichess:old', date: 999_999 });
    expect(await importLichess({ username: user }, () => {}, en)).toMatchObject({ added: 150, invalid: 350 });
    await db.games.clear();
    await db.settings.clear();
    expect((await importLichess({ username: user, max: 50 }, () => {}, en)).added).toBe(50);
    expect(await older()).toMatchObject({ added: 100 });
    expect((await older()).added).toBe(0); // the beginning: nothing more to ask for
    expect(await db.games.count()).toBe(150);
  });

  it('older games after a filtered import start from what was read without the filter: no speed in between is left out', async () => {
    const f = site(1000, (i) => ({ speed: i % 2 ? 'blitz' : 'rapid' }));
    await importLichess({ username: user, max: 50 }, () => {}, en); // the newest 50, both speeds
    expect((await older({ perfType: 'blitz' })).added).toBe(300);
    let added = 0;
    for (let n = 1; n; added += n) n = (await older()).added;
    expect(added).toBe(1000 - 50 - 300);
    const asked = f.mock.calls.length;
    expect((await older()).added).toBe(0);
    expect(f.mock.calls.length).toBe(asked); // read to the beginning, and it remembers
  });

  it('a first import by speed hides nothing from the next plain one, nor from going back', async () => {
    site(400, (i) => ({ speed: i % 2 ? 'blitz' : 'rapid' }));
    await importLichess({ username: user, max: 50, perfType: 'blitz' }, () => {}, en);
    expect((await importLichess({ username: user, max: 50 }, () => {}, en)).added).toBe(25);
    while ((await older()).added);
    expect(await db.games.count()).toBe(400);
  });

  it('games stored before the reach was kept: a filtered import first leaves no gap for the next plain one', async () => {
    site(400, (i) => ({ speed: i % 3 ? 'blitz' : 'rapid' }));
    const rows = (await fetchLichess({ username: user, max: 300, until: 1_000_199 }, () => {}, en)) as GameRow[];
    await db.games.bulkAdd(rows); // the older 200
    await importLichess({ username: user, max: 50, perfType: 'blitz' }, () => {}, en);
    await importLichess({ username: user, max: 50 }, () => {}, en);
    expect(await db.games.count()).toBe(400);
  });

  it('that starting point claims nothing below it: going back still finds a hole in what was stored', async () => {
    site(400, () => ({}));
    const rows = (await fetchLichess({ username: user, max: 400 }, () => {}, en)) as GameRow[];
    await db.games.bulkAdd([...rows.slice(100, 150), ...rows.slice(200)]);
    await importLichess({ username: user, max: 50, color: 'white' }, () => {}, en);
    await importLichess({ username: user }, () => {}, en);
    while ((await older()).added);
    expect(await db.games.count()).toBe(400);
  });

  it('games stored before the reach was kept: going back passes them and finds the gap', async () => {
    site(700, () => ({}));
    const rows = await fetchLichess({ username: user, max: 350 }, () => {}, en);
    await db.games.bulkAdd([...(rows as GameRow[]).slice(0, 320), ...(rows as GameRow[]).slice(340)]); // 20 missing in between
    while ((await older()).added);
    expect(await db.games.count()).toBe(700);
  });
  it('auto-since is not applied when the caller passes until', async () => {
    const f = vi.fn(async (...a: [string]) => (void a, new Response(nd, { status: 200 })));
    vi.stubGlobal('fetch', f);
    await importLichess({ username: user }, () => {}, en);
    await importLichess({ username: user, until: 1_700_000_000_000 }, () => {}, en);
    const url = String(f.mock.calls[1][0]);
    expect(url).toContain('until=1700000000000');
    expect(url).not.toContain('since=');
  });
  it('auto-since is not applied to a filtered import', async () => {
    const f = vi.fn(async (...a: [string]) => (void a, new Response(nd, { status: 200 })));
    vi.stubGlobal('fetch', f);
    await importLichess({ username: user }, () => {}, en);
    await importLichess({ username: user, perfType: 'blitz' }, () => {}, en);
    expect(String(f.mock.calls[1][0])).not.toContain('since=');
  });
  it('404 throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    await expect(importLichess({ username: 'nobody' }, () => {}, en)).rejects.toThrow('No games found for nobody');
  });
  it('a proxy timeout or a non-JSON answer names the site, in plain words', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('upstream timeout', { status: 504 })));
    await expect(importLichess({ username: 'magnus' }, () => {}, en)).rejects.toThrow('Lichess isn’t answering. Try again in a few minutes.');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not json', { status: 200 })));
    await expect(importChesscom({ username: 'hik' }, () => {}, en)).rejects.toThrow('Chess.com isn’t answering. Try again in a few minutes.');
  });
  it('asks the site itself, and our proxy only when the site gives no good answer', async () => {
    const f = vi.fn(async (...a: [string]) => (void a, new Response(nd)));
    vi.stubGlobal('fetch', f);
    const asked = () => f.mock.calls.splice(0).map((c) => String(c[0]).split('?')[0]);
    await fetchLichess({ username: user }, () => {}, en);
    expect(new URL(String(f.mock.calls[0][0])).searchParams.toString()).toBe('max=50&evals=true&clocks=true&opening=true&pgnInJson=true');
    expect(asked()).toEqual([`https://lichess.org/api/games/user/${user}`]);
    for (const direct of [() => Promise.reject(new TypeError('Failed to fetch')), async () => new Response('', { status: 404 }),
      async () => new Response(new ReadableStream({ start: (c) => c.error(new Error('broke off')) }))]) {
      f.mockImplementationOnce(direct);
      expect(await fetchLichess({ username: user }, () => {}, en)).toHaveLength(2);
      expect(asked()).toEqual([`https://lichess.org/api/games/user/${user}`, '/api/lichess/games']);
    }
  });
  it('counts a malformed line once as invalid', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(`{bad
${nd}`, { status: 200 })));
    expect(await importLichess({ username: user }, () => {}, en)).toMatchObject({ added: 2, skipped: 0, invalid: 1 });
  });
});

describe('importChesscom', () => {
  const game = (n: number) => ({ url: `https://www.chess.com/game/live/${n}`, pgn: '1. e4 e5 2. Nf3 Nc6', end_time: n,
    rules: 'chess', time_class: 'blitz', time_control: '300', white: { username: 'hik' }, black: { username: 'op' } });
  const archives = ['https://api.chess.com/pub/player/hik/games/2024/01', 'https://api.chess.com/pub/player/hik/games/2024/02'];

  it('newest month first, stops at max, second import stops at stored date', async () => {
    let feb = [game(200), game(300)];
    const f = vi.fn(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/02') ? { games: feb } : url.endsWith('/01') ? { games: [game(100)] } : { archives })));
    vi.stubGlobal('fetch', f);
    expect(await importChesscom({ username: 'hik', max: 2 }, () => {}, en)).toEqual({ added: 2, skipped: 0, invalid: 0 });
    const urls = f.mock.calls.map((c) => String(c[0]));
    expect(urls[1]).toMatch(/\/02$/);
    expect(urls.some((u) => u.endsWith('/01'))).toBe(false);

    feb = [game(200), game(300), game(400)];
    f.mockClear();
    expect(await importChesscom({ username: 'hik' }, () => {}, en)).toMatchObject({ added: 1, skipped: 0, invalid: 0, since: 300_000 });
    expect(f.mock.calls.some((c) => String(c[0]).endsWith('/01'))).toBe(false);
  });
  it('a speed and dates filter the games and skip months outside them; no auto-since then', async () => {
    const at = (iso: string, n: number, time_class = 'blitz') => ({ ...game(n), end_time: Date.parse(iso) / 1000, time_class });
    const months = ['2024/01', '2024/02', '2024/03'].map((m) => `https://api.chess.com/pub/player/hik/games/${m}`);
    const f = vi.fn(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/03') ? { games: [at('2024-03-05T10:00:00Z', 5)] }
        : url.endsWith('/02') ? { games: [at('2024-02-03T10:00:00Z', 3), at('2024-02-10T10:00:00Z', 4, 'daily'), at('2024-02-20T10:00:00Z', 6, 'rapid')] }
          : url.endsWith('/01') ? { games: [at('2024-01-05T10:00:00Z', 1)] } : { archives: months })));
    vi.stubGlobal('fetch', f);
    await importChesscom({ username: 'hik' }, () => {}, en); // stores the newest, so a plain import would stop there
    await db.games.clear();
    const counts = await importChesscom({ username: 'hik', speed: 'blitz', since: Date.parse('2024-02-03'), until: Date.parse('2024-02-28') }, () => {}, en);
    expect(counts).toEqual({ added: 1, skipped: 0, invalid: 0 });
    expect((await db.games.toArray()).map((g) => g.url)).toEqual(['https://www.chess.com/game/live/3']);
    const asked = f.mock.calls.map((c) => String(c[0])).slice(4); // the second import's requests
    expect(asked.some((u) => u.endsWith('/03') || u.endsWith('/01'))).toBe(false);
    await db.games.clear();
    expect(await importChesscom({ username: 'hik', speed: 'correspondence' }, () => {}, en)).toMatchObject({ added: 1 }); // daily
  });
  it(`a rarely played speed stops after ${MAX_MONTHS} monthly archives and says so`, async () => {
    const many = Array.from({ length: 30 }, (_, i) => `https://api.chess.com/pub/player/hik/games/${2020 + Math.floor(i / 12)}/${String(i % 12 + 1).padStart(2, '0')}`);
    const f = vi.fn(async (url: string) => new Response(JSON.stringify(!url.endsWith('archives') ? { games: [game(1)] } : { archives: many })));
    vi.stubGlobal('fetch', f);
    expect(await importChesscom({ username: 'hik', speed: 'rapid' }, () => {}, en)).toEqual({ added: 0, skipped: 0, invalid: 0, searched: MAX_MONTHS });
    expect(f).toHaveBeenCalledTimes(1 + MAX_MONTHS);
    // exactly as many archives as the cap: all read, nothing left, no note
    f.mockImplementation(async (url: string) => new Response(JSON.stringify(!url.endsWith('archives') ? { games: [game(1)] } : { archives: many.slice(0, MAX_MONTHS) })));
    expect(await importChesscom({ username: 'hik', speed: 'rapid' }, () => {}, en)).not.toHaveProperty('searched');
  });
  it('a malformed game counts as invalid and the rest are still added', async () => {
    const bad = { ...game(150), white: undefined };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/02') ? { games: [game(200), bad] } : url.endsWith('/01') ? { games: [] } : { archives }))));
    expect(await importChesscom({ username: 'hik' }, () => {}, en)).toEqual({ added: 1, skipped: 0, invalid: 1 });
  });
});

describe('importPgnText', () => {
  const ok = ['[Event "x"]', '[White "a"]', '[Black "b"]', '[Result "*"]', '', '1. e4 e5 *'].join(String.fromCharCode(10));
  it('valid -> added, same again -> skipped, garbage -> invalid', async () => {
    expect(await importPgnText(ok, 'white')).toEqual({ added: 1, skipped: 0, invalid: 0 });
    expect(await importPgnText(ok, 'white')).toEqual({ added: 0, skipped: 1, invalid: 0 });
    expect(await importPgnText('not a pgn at all', 'white')).toEqual({ added: 0, skipped: 0, invalid: 1 });
  });
  it('with your names: each game as the side you played, the rest counted as unmatched', async () => {
    const g = (w: string, b: string, m: string) => `[Event "x"]\n[White "${w}"]\n[Black "${b}"]\n[Result "*"]\n\n1. ${m} *`;
    const text = [g('Doe, Jo', 'Other', 'e4 e5'), g('Other', 'jo doe', 'd4 d5'), g('A', 'B', 'c4 c5')].join('\n\n');
    expect(await importPgnText(text, 'white', 'Jo Doe, jd')).toEqual({ added: 2, skipped: 0, invalid: 0, unmatched: 1, players: ['A', 'B'] });
    expect((await db.games.toArray()).map((x) => x.userColor).sort()).toEqual(['black', 'white']);
  });
  it('the first import with Elo sets the level, after one without; then never again', async () => {
    const rated = (elo: number, move = 'e4') => ok.replace('[Result', `[WhiteElo "${elo}"]\n[Result`).replace('1. e4', `1. ${move}`);
    expect((await importPgnText(ok, 'white')).calibrated).toBeUndefined(); // no Elo: nothing to set from, nor flagged
    expect((await importPgnText(rated(2300), 'white')).calibrated).toEqual({ level: 'strong', rating: 2300 });
    await db.settings.delete('level');
    expect((await importPgnText(rated(1300, 'd4'), 'white')).calibrated).toBeUndefined(); // it set a level once
  });
  it('a long-time user keeps the default level: Lichess games from before ratings were stored', async () => {
    const rated = (elo: number, move: string) => ok.replace('[Result', `[WhiteElo "${elo}"]\n[Result`).replace('1. e4', `1. ${move}`);
    await db.settings.put({ key: 'calibrated', value: true }); // written by older versions, even without ratings
    await db.games.put({ id: 'lichess:old', source: 'lichess', white: 'a', black: 'b', userColor: 'white', result: '*', date: 1, pgn: '', importedAt: 0, analysis: 'done' });
    expect((await importPgnText(rated(2300, 'c4'), 'white')).calibrated).toBeUndefined();
  });
  it('a speed you give fills in where the TimeControl has none', async () => {
    const tc = (t: string, move: string) => ok.replace('[Result', `[TimeControl "${t}"]\n[Result`).replace('1. e4', `1. ${move}`);
    await importPgnText([tc('-', 'e4'), tc('180+2', 'd4')].join('\n\n'), 'white', '', 'classical');
    expect((await db.games.toArray()).map((g) => g.speed).sort()).toEqual(['blitz', 'classical']);
  });
});

it('Chess.com: older games go on from the last one read, by speed too, across months', async () => {
  const user = 'someone';
  const at = (m: number, d: number) => Date.UTC(2026, m - 1, d) / 1000;
  const game = (m: number, d: number) => ({ url: `https://www.chess.com/game/live/${m}${d}`, uuid: `${m}-${d}`, rules: 'chess', end_time: at(m, d), time_class: d % 2 ? 'blitz' : 'rapid', time_control: '600',
    white: { username: user, rating: 1500, result: 'win' }, black: { username: 'b', rating: 1500, result: 'resigned' }, pgn: '[Result "1-0"]\n\n1. e4 e5 1-0' });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const m = Number(url.split('/').pop()) || 0;
    return Response.json(m ? { games: Array.from({ length: 20 }, (_, i) => game(m, i + 1)) } : { archives: [1, 2, 3].map((x) => `https://api.chess.com/pub/player/x/games/2026/0${x}`) });
  }));
  expect((await importChesscom({ username: user, max: 5 }, () => {}, en)).added).toBe(5);
  expect((await importChesscom({ username: user, speed: 'blitz', older: true }, () => {}, en)).added).toBe(28);
  expect((await importChesscom({ username: user, older: true }, () => {}, en)).added).toBe(60 - 5 - 28);
});
