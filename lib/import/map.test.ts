import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { lichessToGame, chesscomToGame, nameKeys, pgnToGame, sideOf } from './map';

const line1 = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'e2e/fixtures/lichess-games.ndjson'), 'utf8').split(/\r?\n/).filter(Boolean)[0],
);

describe('lichessToGame', () => {
  it('maps the fixture game', () => {
    const g = lichessToGame(line1, 'drnykterstein', 5);
    expect(g).toMatchObject({ id: 'lichess:HqjDTU4A', white: 'DrNykterstein', userColor: 'white', result: '1-0', timeControl: '180+0', rating: 3177 });
    expect(g.lichessAnalysis?.length).toBe(91);
  });
  it('V21: an arena or Swiss game keeps its event; any other game none', () => {
    expect(lichessToGame({ ...line1, arenaTour: { id: 'x', name: 'Owl Hour Arena' } }, 'drnykterstein', 5)).toMatchObject({ event: 'Owl Hour Arena' });
    expect(lichessToGame({ ...line1, arenaTour: undefined, swiss: 'x', pgn: '[Event "Tuesday Swiss"]\n[Round "3"]\n\n1. e4 *' }, 'drnykterstein', 5))
      .toMatchObject({ event: 'Tuesday Swiss', round: '3' });
    const casual = lichessToGame({ ...line1, arenaTour: undefined }, 'drnykterstein', 5);
    expect(casual).not.toHaveProperty('event');
    expect(casual).not.toHaveProperty('round');
  });
});

describe('variants and dates', () => {
  it('refuses a Lichess or PGN variant, keeps a set-up position', async () => {
    expect(() => lichessToGame({ ...line1, variant: 'kingOfTheHill' }, 'drnykterstein', 5)).toThrow();
    expect(lichessToGame({ ...line1, variant: 'fromPosition' }, 'drnykterstein', 5).id).toBe('lichess:HqjDTU4A');
    await expect(pgnToGame('[Variant "Three-check"]\n\n1. e4 e5 1-0', 'white', 5)).rejects.toThrow();
    expect((await pgnToGame('[Variant "From Position"]\n\n1. e4 e5 1-0', 'white', 5))?.result).toBe('1-0'); // no Result tag: the closing token
  });
  it('a PGN day is the same day in New York and Auckland', async () => {
    const g = await pgnToGame('[Date "2024.05.10"]\n\n1. e4 *', 'white', 5);
    for (const timeZone of ['Pacific/Honolulu', 'America/New_York', 'Pacific/Auckland']) expect(new Date(g!.date).toLocaleDateString('en-CA', { timeZone })).toBe('2024-05-10');
    expect(new Date(Date.UTC(2024, 11, 10, 10)).toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' })).toBe('2024-12-10');
  });
});

describe('chesscomToGame', () => {
  const base = {
    url: 'https://www.chess.com/game/live/1', pgn: '[Result "0-1"]\n\n1. e4 e5 0-1', end_time: 1700000000,
    time_class: 'blitz', time_control: '300', rules: 'chess', white: { username: 'Bob', rating: 1900 }, black: { username: 'Me', rating: 1650 },
  };
  it('maps a standard game', () => {
    expect(chesscomToGame(base, 'me', 1)).toMatchObject({ id: `chesscom:${base.url}`, userColor: 'black', result: '0-1', date: 1700000000000, rating: 1650 });
  });
  it('skips variants', () => {
    expect(chesscomToGame({ ...base, rules: 'chess960' }, 'me', 1)).toBeNull();
  });
  it('V21: a tournament game keeps the PGN event and round; a live game none', () => {
    const pgn = '[Event "Harbour Cup"]\n[Round "2"]\n[Result "0-1"]\n\n1. e4 e5 0-1';
    expect(chesscomToGame({ ...base, pgn, tournament: 'https://example.test/t/1' }, 'me', 1)).toMatchObject({ event: 'Harbour Cup', round: '2' });
    expect(chesscomToGame({ ...base, pgn }, 'me', 1)).not.toHaveProperty('event');
  });
});

describe('pgnToGame', () => {
  it('gives a stable id', async () => {
    const pgn = '[White "a"]\n[Black "b"]\n\n1. e4 e5 *';
    const [a, b] = [await pgnToGame(pgn, 'white', 1), await pgnToGame(`${pgn}\n`, 'white', 2)];
    expect(a!.id).toBe(b!.id);
    expect(a!.id).toMatch(/^pgn:[0-9a-f]{16}$/);
    expect(a).not.toHaveProperty('rating');
  });
  it("keeps your side's Elo", async () => {
    const pgn = '[White "a"]\n[Black "b"]\n[WhiteElo "2210"]\n[BlackElo "?"]\n\n1. e4 e5 *';
    expect((await pgnToGame(pgn, 'white', 1))!.rating).toBe(2210);
    expect(await pgnToGame(pgn, 'black', 1)).not.toHaveProperty('rating');
  });
  it('a date with only its year sorts by it, and is no day to show (118)', async () => {
    const at = async (d: string) => { const g = (await pgnToGame(`[Date "${d}"]\n\n1. e4 *`, 'white', 5))!; return [g.date === 5 ? 'now' : new Date(g.date).toISOString().slice(0, 10), g.undated]; };
    expect(await at('1998.??.??')).toEqual(['1998-01-01', true]);
    expect(await at('1998.05.??')).toEqual(['1998-05-01', true]);
    expect(await at('2024.05.10')).toEqual(['2024-05-10', undefined]);
    for (const d of ['????.??.??', '', '0000.00.00']) expect(await at(d), d).toEqual(['now', true]);
  });
  it('a signed move or [Variant "Normal"] is imported; the id stays the hash of the text as given (120)', async () => {
    const text = '[Variant "Normal"]\n\n1. e4 a6 2. e5 d5 3. exd6 e.p. *';
    expect((await pgnToGame(text, 'white', 5))!.pgn).toBe(text);
    expect((await pgnToGame('1. e4 e5 *', 'white', 5))!.id).toBe('pgn:4dcde10893803ff8');
    await expect(pgnToGame('[Variant "Atomic"]\n\n1. e4 *', 'white', 5)).rejects.toThrow('variant');
  });
  it('your names set the colour per game; "Surname, First" matches "First Surname"; no match is null', async () => {
    const game = (w: string, b: string) => `[White "${w}"]\n[Black "${b}"]\n\n1. e4 e5 *`;
    const keys = nameKeys('me_online, Ana María Pérez');
    expect((await pgnToGame(game('Someone', 'ME_ONLINE'), keys, 1))!.userColor).toBe('black');
    expect((await pgnToGame(game('Perez, Ana Maria', 'Someone'), keys, 1))!.userColor).toBe('white');
    expect(await pgnToGame(game('Someone', 'Other'), keys, 1)).toBeNull();
    expect(sideOf({ White: 'Perez, Ana' }, keys)).toBeUndefined(); // a part of the name is not the name
    // 216: typed as the PGN writes it, alone or in a list
    for (const n of ['Holm, Ida', 'Ida Holm', 'ida holm', 'me_online, Holm, Ida', 'Pia Muster, Ida Holm', 'Holm, Ida, Muster, Pia']) expect(sideOf({ White: 'X', Black: 'Holm, Ida' }, nameKeys(n)), n).toBe('black');
    expect(sideOf({ White: 'Muster, Pia' }, nameKeys('Ida Holm, Pia Muster'))).toBe('white');
    expect(sideOf({ White: 'Holm, Pia' }, nameKeys('Holm, Ida'))).toBeUndefined();
    expect(sideOf({ White: 'Ida', Black: 'Holm, Ida' }, nameKeys('Holm, Ida'))).toBe('black'); // the fuller name is you (307)
    expect(nameKeys(' , ')).toEqual([]);
    // a hyphenated double-barrelled name matches the same name with spaces, either way round; still whole names only
    const dbl = nameKeys('Lia Marsh-Quill');
    expect(sideOf({ White: 'Marsh Quill, Lia' }, dbl)).toBe('white');
    expect(sideOf({ Black: 'Lia Marsh\u2011Quill' }, nameKeys('Lia Marsh Quill'))).toBe('black'); // a non-breaking hyphen
    expect(sideOf({ White: 'Quill, Lia' }, dbl)).toBeUndefined();
  });
  it('the speed comes from the TimeControl, so the games filter finds it', async () => {
    const pgn = (tc: string) => `[White "a"]\n[Black "b"]\n[TimeControl "${tc}"]\n\n1. e4 e5 *`;
    expect((await pgnToGame(pgn('40/5400+30:1800+30'), 'white', 1))!.speed).toBe('classical');
    expect((await pgnToGame(pgn('180+2'), 'white', 1))!.speed).toBe('blitz');
    expect(await pgnToGame(pgn('-'), 'white', 1)).not.toHaveProperty('speed');
  });
  it('V21: keeps the Event, Round and TimeControl tags; "?" and "-" are none', async () => {
    const pgn = (ev: string, rd: string) => `[Event "${ev}"]\n[Round "${rd}"]\n[White "a"]\n[Black "b"]\n[TimeControl "5400+30"]\n\n1. e4 e5 *`;
    expect(await pgnToGame(pgn(' Riverbend Open ', '4.2'), 'white', 1)).toMatchObject({ event: 'Riverbend Open', round: '4.2', timeControl: '5400+30' });
    const none = await pgnToGame(pgn('?', '-'), 'white', 1);
    expect(none).not.toHaveProperty('event');
    expect(none).not.toHaveProperty('round');
  });
});
