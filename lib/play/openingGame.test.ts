import { describe, expect, it } from 'vitest';
import { agree, commonStart, onLine, openingTags, parseGame, stateOf, takeBack, type OpeningGame } from './openingGame';
import { pgn } from './game';

const s = (x: string) => x.split(' ');
const game = (moves: string, you: 'w' | 'b' = 'w'): OpeningGame => ({ guide: 'italian', start: 5, moves: s(moves), you, spec: { kind: 'bot', level: 1 } });
const ITALIAN = 'e4 e5 Nf3 Nc6 Bc4';

describe('a game from an opening', () => {
  it('follows the main line until a move leaves it, or the line ends', () => {
    expect(onLine(game(ITALIAN))).toEqual({ next: 'Bc5' });
    expect(onLine(game(`${ITALIAN} Bc5 d4 exd4`))).toEqual({ left: 6 });
    expect(onLine({ ...game(ITALIAN), guide: undefined })).toEqual({});
    expect(onLine(game(`${ITALIAN} Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6 h3`))).toEqual({ next: undefined });
  });
  it('takes back your move with the reply, never a move of the opening', () => {
    expect(takeBack(game(`${ITALIAN} Bc5 d4 exd4`)).moves).toEqual(s(`${ITALIAN} Bc5`));
    expect(takeBack(game(`${ITALIAN} Bc5 d4`)).moves).toEqual(s(`${ITALIAN} Bc5`)); // the bot is thinking
    expect(takeBack(game(`${ITALIAN} Bc5`)).moves).toEqual(s(`${ITALIAN} Bc5`));
    expect(takeBack(game(`${ITALIAN} Bc5 c3`, 'b')).moves).toEqual(s(ITALIAN));
  });
  it('comes back from storage only when it is a whole, legal game', () => {
    const g = game(`${ITALIAN} Bc5`);
    expect(parseGame(JSON.stringify(g))).toEqual(g);
    expect(stateOf({ ...g, resigned: true })).toMatchObject({ status: 'resigned', winner: 'b' });
    for (const bad of [null, '{', '{}', JSON.stringify({ ...g, moves: s('e4 Ke7') }), JSON.stringify({ ...g, guide: 'x' }), JSON.stringify({ ...g, spec: { kind: 'bot', level: 99 } })])
      expect(parseGame(bad)).toBeNull();
  });
  it('starts an opening of your own where most of its games agree', () => {
    expect(commonStart([s('e4 d5 exd5 Qxd5 Nc3'), s('e4 d5 exd5 Nf6'), s('e4 d5 exd5 Qxd5 Nf3')])).toEqual(s('e4 d5 exd5 Qxd5'));
    expect(commonStart([])).toEqual([]);
  });
  it('is named by what was played, not by the guide it started from', () => {
    const name = (guide: OpeningGame['guide'], moves: string) => openingTags({ ...game(moves), guide });
    expect(name('queens-gambit', 'd4 d5 c4 c6 Nf3')).toEqual({ Opening: 'Slav Defense', ECO: 'D10' });
    expect(name('queens-gambit', 'd4 d5 c4 dxc4')).toEqual({ Opening: "Queen's Gambit Accepted", ECO: 'D20' });
    expect(name('queens-gambit', 'd4 d5 c4 e6 Nc3')).toEqual({ Opening: "Queen's Gambit Declined", ECO: 'D06' });
    expect(name('kings-indian', 'd4 Nf6 c4 g6 Nc3 d5')).toEqual({ Opening: 'Grünfeld Defense', ECO: 'D80' });
    expect(name(undefined, 'd4 d5 c4 c6')).toBeUndefined();
  });
  it('two tabs whose bots answer at the same moment end with the same game', () => {
    const [a, b] = [game(`${ITALIAN} Bc5`), game(`${ITALIAN} Nf6`)];
    expect(agree(a, b)).toEqual(agree(b, a));
    expect(agree(game(ITALIAN), a)).toBe(a); // the other tab is a move ahead
    expect(agree(a, game('e4 e5 Nf3'))).toEqual(game('e4 e5 Nf3')); // or took moves back
    expect(agree(a, { ...b, resigned: true }).resigned).toBe(true);
    expect(agree(null, a)).toBe(a);
  });
  it('writes its tags into the PGN', () => {
    expect(pgn(stateOf(game(ITALIAN)), 'A', 'B', { Opening: 'Italian Game' })).toContain('[Opening "Italian Game"]');
  });
});
