import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpponent, OpponentError } from './opponents';
import { createT } from '@/lib/i18n/t';
import { MESSAGES } from '@/lib/i18n/messages';

const en = createT('en', MESSAGES.en);

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const tick = () => new Promise((r) => setTimeout(r, 0));

function fake(auto = true) {
  const sent: unknown[] = [];
  const w = {
    sent,
    terminated: false,
    onmessage: null as ((e: MessageEvent) => void) | null,
    onerror: null as ((e: ErrorEvent) => void) | null,
    postMessage(m: unknown) {
      sent.push(m);
      if (auto && m === 'uci') queueMicrotask(() => w.emit('uciok'));
      if (auto && m === 'isready') queueMicrotask(() => w.emit('readyok'));
    },
    terminate() {
      w.terminated = true;
    },
    emit(d: unknown) {
      w.onmessage?.({ data: d } as MessageEvent);
    },
  };
  return w;
}

afterEach(() => vi.useRealTimers());

describe('createOpponent', () => {
  it('labels', () => {
    expect(createOpponent({ kind: 'bot', level: 1 }, en, { botWorker: fake }).label).toBe('Sprout (about 400)');
    expect(createOpponent({ kind: 'stockfish', elo: 1500 }, en, { engineWorker: fake }).label).toBe('Stockfish 1500');
  });

  it('stockfish limits strength and clamps elo', async () => {
    for (const [elo, want] of [[1200, 1320], [4000, 3190]]) {
      const w = fake();
      createOpponent({ kind: 'stockfish', elo }, en, { engineWorker: () => w });
      await tick();
      expect(w.sent).toContain('setoption name UCI_LimitStrength value true');
      expect(w.sent).toContain(`setoption name UCI_Elo value ${want}`);
    }
  });

  it('stockfish plays movetime 500', async () => {
    const w = fake();
    const o = createOpponent({ kind: 'stockfish', elo: 1500 }, en, { engineWorker: () => w });
    const p = o.move(START);
    await tick();
    expect(w.sent).toContain('go movetime 500');
    w.emit('bestmove d2d4');
    expect(await p).toBe('d2d4');
  });

  it('stockfish retries on a fresh worker after the engine fails', async () => {
    const workers = [fake(false), fake()];
    let n = 0;
    const o = createOpponent({ kind: 'stockfish', elo: 1500 }, en, { engineWorker: () => workers[n++] });
    const p = o.move(START);
    workers[0].onerror?.({ message: 'boom' } as ErrorEvent);
    await expect(p).rejects.toThrow();
    expect(workers[0].terminated).toBe(false);
    const q = o.move(START);
    await tick();
    expect(workers[0].terminated).toBe(true);
    expect(workers[1].sent).toContain('go movetime 500');
    workers[1].emit('bestmove e2e4');
    expect(await q).toBe('e2e4');
  });

  it('bot resolves with the worker uci, ignoring stale ids', async () => {
    const w = fake();
    const o = createOpponent({ kind: 'bot', level: 3 }, en, { botWorker: () => w, seed: 7 });
    const p = o.move(START);
    expect(w.sent[0]).toEqual({ id: 1, fen: START, level: 3, seed: 7 });
    w.emit({ id: 99, uci: 'a2a3' });
    w.emit({ id: 1, uci: 'e2e4' });
    expect(await p).toBe('e2e4');
  });

  it('bot error rejects with OpponentError', async () => {
    const w = fake();
    const p = createOpponent({ kind: 'bot', level: 1 }, en, { botWorker: () => w }).move(START);
    w.emit({ id: 1, uci: null, error: 'boom' });
    await expect(p).rejects.toThrow(OpponentError);
  });

  it('times out after 10 s', async () => {
    vi.useFakeTimers();
    const p = createOpponent({ kind: 'bot', level: 1 }, en, { botWorker: () => fake() }).move(START);
    const assertion = expect(p).rejects.toMatchObject({ name: 'OpponentError', message: 'bot timeout' });
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
  });

  it('dispose terminates, rejects pending, ignores late replies', async () => {
    const w = fake();
    const o = createOpponent({ kind: 'bot', level: 1 }, en, { botWorker: () => w });
    const p = o.move(START);
    o.dispose();
    expect(w.terminated).toBe(true);
    await expect(p).rejects.toThrow(OpponentError);
    w.emit({ id: 1, uci: 'e2e4' });
    await expect(o.move(START)).rejects.toThrow(OpponentError);
  });

  it('stockfish dispose terminates', () => {
    const w = fake();
    createOpponent({ kind: 'stockfish', elo: 1500 }, en, { engineWorker: () => w }).dispose();
    expect(w.terminated).toBe(true);
  });
});
