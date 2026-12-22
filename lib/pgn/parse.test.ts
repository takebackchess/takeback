import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parsePgn, readPgnFile, splitPgns } from './parse';

const line1 = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'e2e/fixtures/lichess-games.ndjson'), 'utf8').split(/\r?\n/).filter(Boolean)[0],
);

describe('parsePgn', () => {
  it('reads plies, clocks and evals from the fixture', () => {
    const { plies } = parsePgn(line1.pgn);
    expect(plies.length).toBe(91);
    expect(plies[0]).toMatchObject({ ply: 1, san: 'd4', uci: 'd2d4', clockMs: 180000, score: { cp: 15 } });
  });
  it('reads mate evals', () => {
    const { plies } = parsePgn('1. e4 { [%eval #-3] [%clk 0:00:09.5] } 1-0');
    expect(plies[0].score).toEqual({ mate: -3 });
    expect(plies[0].clockMs).toBe(9500);
  });
  it('reads two comments after one move, as Lichess annotates, and around a variation', () => {
    const { plies } = parsePgn('1. e4 { [%eval 0.3] [%clk 0:03:00] } { B00 King\'s Pawn } 1... e5 { a; (b) } (1... c5 { x (y) } (1... e6) 2. Nf3) { [%clk 0:02:58] } 2. Nf3 1-0');
    expect(plies.map((p) => p.san)).toEqual(['e4', 'e5', 'Nf3']);
    expect(plies.map((p) => p.clockMs)).toEqual([180000, 178000, undefined]);
    expect(plies[0].score).toEqual({ cp: 30 });
  });
  it('reads a tag with escaped quotes and one with brackets', () => {
    const { headers, plies } = parsePgn('[Event "The \\"Rapid\\" (A) {x} Cup"]\n[Site "a; b"]\n\n1. e4 ; best by test (really)\n1... e5 *');
    expect(headers.Event).toBe("The 'Rapid' (A) {x} Cup");
    expect(headers.Site).toBe('a; b');
    expect(plies).toHaveLength(2);
  });
  it('throws on garbage', () => {
    expect(() => parsePgn('garbage')).toThrow('invalid pgn');
  });
});

describe('splitPgns', () => {
  it('splits two pasted games', () => {
    const g = '[Event "a"]\n\n1. e4 e5 1-0';
    expect(splitPgns(`${g}\n\n${g}\n`).length).toBe(2);
  });
});

it('reads a file in UTF-8 or, failing that, Latin-1', async () => {
  const text = '[White "Müller"]';
  expect(await readPgnFile(new Blob([text]))).toBe(text);
  expect(await readPgnFile(new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))]))).toBe(text);
});
