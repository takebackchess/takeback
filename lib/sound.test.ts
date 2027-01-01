import { describe, expect, it, vi } from 'vitest';
import { nearMove, oneMove, playMove, soundFor } from './sound';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
it('a capture removes a piece; a check wins over both', () => {
  expect(soundFor(START, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', false)).toBe('move');
  expect(soundFor(START, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBN1 b Qkq - 0 1', false)).toBe('capture');
  expect(soundFor(START, START, true)).toBe('check');
});
it('stays silent without Web Audio', () => {
  expect(() => playMove('move')).not.toThrow();
});

it('moves in quick succession: the first and the last sound, not the ones between (391)', () => {
  vi.useFakeTimers();
  const start = vi.fn(), node = { connect: () => node, start, gain: {}, frequency: {}, Q: {} };
  class Ctx { state = 'running'; currentTime = 0; sampleRate = 1000; destination = node; createBuffer = () => ({ getChannelData: () => [] }); createBufferSource = () => node; createBiquadFilter = () => node; createGain = () => node; }
  vi.stubGlobal('AudioContext', Ctx);
  vi.advanceTimersByTime(3_600_000); // the pretend clock starts at 0: past the real one the test above used, however slowly this file loaded
  for (let i = 0; i < 20; i++) { playMove('move'); vi.advanceTimersByTime(100); }
  vi.advanceTimersByTime(1000);
  expect(start).toHaveBeenCalledTimes(2);
  playMove('move'); // at a walking pace each has its sound
  vi.advanceTimersByTime(300);
  playMove('move');
  expect(start).toHaveBeenCalledTimes(4);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('oneMove', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  it('is one legal move apart, whatever the move counters say', () => {
    expect(oneMove(start, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')).toBe(true);
    expect(oneMove(start, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 7')).toBe(true);
  });
  it('is not two moves apart, the same position, or garbage', () => {
    expect(oneMove(start, 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2')).toBe(false);
    expect(oneMove(start, start)).toBe(false);
    expect(oneMove('nonsense', start)).toBe(false);
  });
});

describe('nearMove', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const e4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const e4e5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const e4e5Nf3 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
  it('sounds for one or two moves on and one back, not three', () => {
    expect(nearMove(start, e4)).toBe(true);
    expect(nearMove(start, e4e5)).toBe(true);
    expect(nearMove(e4, start)).toBe(true);
    expect(nearMove(start, e4e5Nf3)).toBe(false);
  });
});
