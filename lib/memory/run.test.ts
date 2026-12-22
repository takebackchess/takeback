import { describe, expect, it } from 'vitest';
import { reduce, type RunState } from './run';
import { fromFen } from './positions';
import { score } from './score';

const FEN = '4k3/8/8/8/8/8/4P3/4K2R w - - 0 1';
const idle: RunState = { phase: 'settings' };

describe('run reducer', () => {
  it('goes settings → study → rebuild → result → settings', () => {
    let s = reduce(idle, { type: 'start', fen: FEN, count: 4, seconds: 0 });
    expect(s).toMatchObject({ phase: 'study', fen: FEN, count: 4, left: undefined });
    s = reduce(s, { type: 'ready' });
    expect(s).toMatchObject({ phase: 'rebuild', timedOut: false });
    const answer = fromFen(FEN);
    s = reduce(s, { type: 'submit', answer });
    expect(s.phase).toBe('result');
    expect(s.phase === 'result' && s.diff).toEqual(score(fromFen(FEN), answer));
    expect(reduce(s, { type: 'again' })).toEqual(idle);
  });

  it('counts down and ends the study when time is up', () => {
    let s = reduce(idle, { type: 'start', fen: FEN, count: 4, seconds: 3 });
    expect(s).toMatchObject({ left: 3 });
    s = reduce(reduce(s, { type: 'tick' }), { type: 'tick' });
    expect(s).toMatchObject({ phase: 'study', left: 1 });
    s = reduce(s, { type: 'tick' });
    expect(s).toMatchObject({ phase: 'rebuild', timedOut: true });
  });

  it('ignores ticks without a countdown and events from the wrong phase', () => {
    const s = reduce(idle, { type: 'start', fen: FEN, count: 4, seconds: 0 });
    expect(reduce(s, { type: 'tick' })).toBe(s);
    expect(reduce(s, { type: 'submit', answer: {} })).toBe(s);
    expect(reduce(idle, { type: 'ready' })).toBe(idle);
  });

  it('a wrong answer scores the diff; try again starts from the result', () => {
    let s = reduce(idle, { type: 'start', fen: FEN, count: 4, seconds: 0 });
    s = reduce(reduce(s, { type: 'ready' }), { type: 'submit', answer: { e1: 'K' } });
    expect(s.phase === 'result' && s.diff.missing.length).toBe(3);
    expect(reduce(s, { type: 'start', fen: FEN, count: 4, seconds: 5 })).toMatchObject({ phase: 'study', left: 5 });
  });

  it('abandon during study or rebuild returns to settings with no result', () => {
    const study = reduce(idle, { type: 'start', fen: FEN, count: 4, seconds: 10 });
    expect(reduce(study, { type: 'abandon' })).toEqual(idle);
    expect(reduce(reduce(study, { type: 'ready' }), { type: 'abandon' })).toEqual(idle);
  });
});
