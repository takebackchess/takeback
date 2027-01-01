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
  it('one sign does not lose the game: e.p., ++, (Q), figurines and evaluation signs (120)', () => {
    const sans = (p: string) => parsePgn(p).plies.map((x) => x.san).join(' ');
    expect(sans('1. e4 a6 2. e5 d5 3. exd6 e.p. {taken e.p.} Nf6?! ± 4. ♘f3 +- (4. d4 (4. d3) e6) 4… e6 ½–½')).toBe('e4 a6 e5 d5 exd6 Nf6 Nf3 e6');
    expect(sans('1. f3 e5 2. g4 Qh4++ 0–1')).toBe('f3 e5 g4 Qh4#');
    expect(sans('[FEN "r3k3/1P6/8/8/8/8/8/4K3 w - - 0 1"]\n\n1. bxa8(Q)+ (1. b8(Q)+) Kd7 *')).toBe('bxa8=Q+ Kd7');
    for (const bad of ['1. e4 e5 2. Ke3 *', '1. e4 Sf6 2. e5 *', '1. e4 -- 2. d4 *', '1. \uFFFDf3 d5 *', '1. e4 e5 2. Nf6± *']) expect(() => parsePgn(bad), bad).toThrow('invalid pgn');
  });
  it('reads a clock written without its hours (119)', () => {
    expect(parsePgn('1. e4 {[%clk 9:46]} e5 {[%clk 0:09:46]} 2. d4 {[%clk 9:40.5]} *').plies.map((p) => p.clockMs)).toEqual([586000, 586000, 580500]);
  });
  it('throws on garbage', () => {
    expect(() => parsePgn('garbage')).toThrow('invalid pgn');
  });
});

describe('splitPgns', () => {
  it('splits games without an [Event] line, and keeps the good ones beside them', () => {
    const full = '[Event "a"]\n[White "x"]\n\n1. e4 {[%clk 0:01:00] a note\n[%eval 0.2]} e5 1-0', bare = '[White "y"]\n[Black "z"]\n\n1. d4 d5\n2. c4 *';
    expect(splitPgns(`${bare}\r\n\r\n${full}\n\n${bare}\n${bare}\n`)).toEqual([bare, full, bare, bare]);
    expect(splitPgns('% made by a program\n[White "y"]\n\n1. d4 *')).toHaveLength(1);
    expect(splitPgns('1. e4 e5 *')).toHaveLength(1);
  });
  it('keeps a game whole when [Event] is not its first tag', () => {
    const late = '[White "y"]\n[Event "a"]\n[Black "z"]\n\n1. d4 d5 *', empty = '[Event "a"]\n[White "x"]';
    expect(splitPgns(`${late}\n\n${late}\n`)).toEqual([late, late]);
    expect(splitPgns(`${empty}\n\n${empty}\n\n1. e4 *\n${late}`)).toEqual([empty, `${empty}\n\n1. e4 *`, late]);
  });
  it('splits two pasted games', () => {
    const g = '[Event "a"]\n\n1. e4 e5 1-0';
    expect(splitPgns(`${g}\n\n${g}\n`).length).toBe(2);
  });
  it('tells games without tags apart by their moves (458)', () => {
    const a = '1. e4 e5 2. Nf3 Nc6', b = '1.d4 d5\n\n2.c4 e6', tagged = '[White "x"]\n\n1. c4 e5 1-0';
    for (const [x, y] of [[`${a} 1-0`, `${b} *`], [a, b], [`${a} 1/2-1/2`, 'd4 d5'], [`${a} {note} 0–1`, '{Second game} 1. d4 d5'], [tagged, a], [`${a} 1-0 {resigns}`, b], [a, tagged]])
      for (const gap of ['\n\n', '\n', ' ']) {
        if (y === tagged && gap === ' ') continue; // a tag starts its own line
        const games = splitPgns(x + gap + y);
        expect(games, x + gap + y).toHaveLength(2);
        expect(games.map((g) => parsePgn(g).plies[0].san), x + gap + y).toEqual([x, y].map((g) => parsePgn(g).plies[0].san));
      }
    expect(splitPgns(`${a} 1-0\n\n${a} 1-0\n\n${b}`)).toEqual([`${a} 1-0`, `${a} 1-0`, b]);
  });
  it('a bad game beside a good one stays a game of its own, so the import can count it (458)', () => {
    expect(splitPgns('1. e4 e5 2. Ke3 1-0\n\n1. d4 d5 *')).toEqual(['1. e4 e5 2. Ke3 1-0', '1. d4 d5 *']);
  });
  it('keeps one game whole: comments, variations, "1...", blank lines, a date or a second result after the end (458)', () => {
    for (const g of ['{Lost 1-0 last time. 1. d4 was better} 1. e4 {1-0 1. d4} 1... e5 (1... c5 2. Nf3 *) (1. d4 d5) 2. Nf3 ; 1-0 1. c4\n\n2... Nc6 1-0',
      '1. e4 1. ... e5 2. Nf3 *', '1. e4 {x} 1… e5 *', '1. e4 e5 1-0 1-0', '1. e4 e5 1-0 21.12.2026', '1. e4 e5 1-0 1.12.2026', '[Result "1-0"]\n\n1. e4 e5 1-0', line1.pgn.trim()])
      expect(splitPgns(g)).toEqual([g]);
  });
});

it('reads a file in UTF-8 or, failing that, Latin-1', async () => {
  const text = '[White "Müller"]';
  expect(await readPgnFile(new Blob([text]))).toBe(text);
  expect(await readPgnFile(new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))]))).toBe(text);
});
