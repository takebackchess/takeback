import { Engine, pickEngineFile, type WorkerLike } from '@/lib/engine/uci';
import { createBotWorker } from '@/lib/bot/client';
import { LEVELS } from '@/lib/bot/levels';
import type { T } from '@/lib/i18n/t';

export type OpponentSpec = { kind: 'bot'; level: number } | { kind: 'stockfish'; elo: number };
export interface Opponent {
  label: string;
  move(fen: string): Promise<string | null>;
  dispose(): void;
}
export class OpponentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OpponentError';
  }
}

const MOVE_TIMEOUT_MS = 10_000;

type Deps = { botWorker?: () => WorkerLike; engineWorker?: () => WorkerLike; seed?: number };
type Pending = { resolve: (u: string | null) => void; reject: (e: Error) => void };

/** Rejects with OpponentError('bot timeout') after 10 s. */
function withTimeout<T>(run: (reject: (e: Error) => void) => Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => {
      reject(new OpponentError('bot timeout'));
    }, MOVE_TIMEOUT_MS);
    run(reject).then(resolve, reject).finally(() => clearTimeout(t));
  });
}

export function createOpponent(spec: OpponentSpec, t: T, deps: Deps = {}): Opponent {
  let disposed = false;
  let cancel: ((e: Error) => void) | null = null;
  const track = <T>(p: (reject: (e: Error) => void) => Promise<T>) =>
    withTimeout((reject) => {
      cancel = reject;
      return disposed ? Promise.reject(new OpponentError('disposed')) : p(reject);
    });

  if (spec.kind === 'stockfish') {
    const elo = Math.min(3190, Math.max(1320, Math.round(spec.elo)));
    const make = () => {
      const e = new Engine((deps.engineWorker ?? (() => new Worker(pickEngineFile(crossOriginIsolated))))());
      e.setOption('UCI_LimitStrength', true);
      e.setOption('UCI_Elo', elo);
      return e;
    };
    let engine = make();
    let broken = false;
    return {
      label: `Stockfish ${spec.elo}`,
      move: (fen) =>
        track(() => {
          // A failed Engine stays failed, so "Try again" needs a fresh worker.
          if (broken) {
            engine.terminate();
            engine = make();
            broken = false;
          }
          return engine.play(fen, 500).catch((e: Error) => {
            if (e.message !== 'superseded') broken = true;
            throw e;
          });
        }),
      dispose() {
        disposed = true;
        engine.terminate(); // rejects the pending search
      },
    };
  }

  const L = LEVELS.find((l) => l.id === spec.level);
  if (!L) throw new OpponentError(`unknown level ${spec.level}`);
  const worker = (deps.botWorker ?? (createBotWorker as () => WorkerLike))();
  let id = 0;
  let pending: Pending | null = null;
  let seed = deps.seed ?? Date.now();
  worker.onmessage = (e) => {
    const d = e.data as { id: number; uci: string | null; error?: string };
    if (disposed || d.id !== id || !pending) return;
    const p = pending;
    pending = null;
    if (d.error) p.reject(new OpponentError(d.error));
    else p.resolve(d.uci);
  };
  worker.onerror = (e) => {
    const p = pending;
    pending = null;
    p?.reject(new OpponentError(e.message ? `bot failed: ${e.message}` : 'bot failed to start'));
  };
  return {
    label: `${t(`play.bot.${L.id}`)} (${t('play.about', { n: L.about })})`,
    move: (fen) =>
      track(
        (reject) =>
          new Promise<string | null>((resolve) => {
            pending?.reject(new OpponentError('superseded'));
            pending = { resolve, reject };
            worker.postMessage({ id: ++id, fen, level: L.id, seed: seed++ });
          }),
      ),
    dispose() {
      disposed = true;
      pending = null;
      cancel?.(new OpponentError('disposed'));
      worker.terminate();
    },
  };
}
