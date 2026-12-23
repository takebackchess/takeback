import { describe, expect, it, vi } from 'vitest';
import type { Analysis } from '@/lib/engine/uci';
import type { GameRow } from '@/lib/types';
import { firstMistake, readingOrder } from './firstMistake';
import { SAFE, SANS, STORY, STRONG, TURN } from './story';
import { Chess } from 'chess.js';

const row = (o: Partial<GameRow>): GameRow => ({ id: 'g', source: 'lichess', white: 'me', black: 'you', userColor: 'white', result: '0-1',
  date: 1, pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1', importedAt: 1, analysis: 'pending', ...o });
const BEFORE = STORY[TURN].fen, AFTER = STORY[TURN + 1].fen;

/** White is fine until 4.Nxe5, and lost after it. */
const engine = (over: Partial<Analysis> = {}) => ({ setOption: vi.fn(), analyse: vi.fn(async (fen: string): Promise<Analysis> =>
  fen === BEFORE ? { bestUci: 'f3d4', score: { cp: 120 }, second: { cp: -60 }, pv: [], depth: 18, ...over }
    : { bestUci: null, score: { cp: fen === AFTER || STORY.findIndex((s) => s.fen === fen) > TURN ? -500 : 100 }, pv: [], depth: 18 }) });

describe('firstMistake', () => {
  it('finds the move that lost the game, with the answer and the time it took', async () => {
    const pgn = '[TimeControl "300+0"]\n\n1. e4 { [%clk 0:04:59] } e5 { [%clk 0:04:59] } 2. Nf3 { [%clk 0:04:57] } Nc6 { [%clk 0:04:58] } 3. Bc4 { [%clk 0:04:54] } Nd4 { [%clk 0:04:57] } 4. Nxe5 { [%clk 0:04:50] } Qg5 { [%clk 0:04:56] } 0-1';
    const seen: string[] = [];
    const m = await firstMistake([row({ pgn, timeControl: '300+0' })], engine(), { onRead: (r) => seen.push(r.uci) });
    expect(m).toMatchObject({ san: 'Nxe5', bestUci: 'f3d4', prevUci: 'c6d4', fen: BEFORE, spentMs: 4000 });
    expect(seen).toEqual(['c6d4']);
  });
  it('passes over a position with two good answers, and a move the deeper look clears', async () => {
    expect(await firstMistake([row({})], engine({ second: { cp: 110 } }))).toBeNull();
    expect(await firstMistake([row({})], engine({ bestUci: 'f3e5' }))).toBeNull();
  });
  it('takes the scores the site already gave instead of searching', async () => {
    const e = engine();
    const lichessAnalysis = SANS.map((_, i) => ({ eval: i < TURN ? 100 : -500 }));
    expect(await firstMistake([row({ lichessAnalysis })], e)).toMatchObject({ san: 'Nxe5' });
    expect(e.analyse).toHaveBeenCalledTimes(2); // only the deeper look
  });
  it('looks again at a move the quick look only half suspected, once nothing worse stood', async () => {
    // the quick look (depth 8) sees about 11 % lost; the deeper one sees the game lost
    const analyse = vi.fn(async (fen: string, depth: number): Promise<Analysis> => depth === 8
      ? { bestUci: null, score: { cp: STORY.findIndex((s) => s.fen === fen) > TURN ? -20 : 100 }, pv: [], depth: 8 }
      : engine().analyse(fen));
    expect(await firstMistake([row({})], { setOption: vi.fn(), analyse })).toMatchObject({ san: 'Nxe5', bestUci: 'f3d4' });
  });
  it('stops at the time limit and when it is called off', async () => {
    let clock = 0;
    expect(await firstMistake([row({})], engine(), { now: () => (clock += 100), budget: 50 })).toBeNull();
    expect(await firstMistake([row({})], engine(), { signal: AbortSignal.abort() })).toBeNull();
  });
  it('reads lost games first, the evaluated and newest of them before the others', () => {
    const g = [row({ id: 'won', result: '1-0', date: 9 }), row({ id: 'old', date: 1 }), row({ id: 'new', date: 5 }), row({ id: 'scored', date: 2, lichessAnalysis: [] })];
    expect(readingOrder(g).map((x) => x.id)).toEqual(['scored', 'new', 'old', 'won']);
  });
});

describe('the story on the first screen', () => {
  it('ends in mate, and every move it judges is legal where White goes wrong', () => {
    expect(new Chess(STORY.at(-1)!.fen).isCheckmate()).toBe(true);
    expect(new Chess(BEFORE).moves()).toEqual(expect.arrayContaining([...STRONG, ...SAFE, 'Nxe5']));
  });
});
