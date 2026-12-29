'use client';

import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Button, Field, Popover } from '@/components/ui';
import { useT } from '@/components/i18n/I18nProvider';
import { formatScore } from '@/lib/analysis/score';
import { cloudEval } from '@/lib/engine/cloud';
import { Engine, pickEngineFile, type Live } from '@/lib/engine/uci';
import { ENGINE_DEFAULTS, HASH_MB, SECONDS, getEngine, setEngine, type EngineSettings } from '@/lib/settings';
import { San } from '@/components/chess/San';

const MORE_DEPTH = 5, MORE_SECONDS = 10; // what one press of "+" adds

/** "12... Nf6 13. Bg5 h6", numbered from the position, up to `max` moves. */
export function pvSan(fen: string, pv: string[], max = 10): string {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const u of pv.slice(0, max)) {
    const n = c.moveNumber(), white = c.turn() === 'w';
    try {
      const san = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san;
      out.push(white ? `${n}. ${san}` : out.length ? san : `${n}... ${san}`);
    } catch { break; }
  }
  return out.join(' ');
}

type Source = 'cloud' | 'local';
type Limit = { depth: number } | { movetime: number };
const limitOf = (s: EngineSettings, more: number): Limit =>
  s.seconds ? { movetime: (s.seconds + more * MORE_SECONDS) * 1000 } : { depth: s.depth + more * MORE_DEPTH };
// Threads need SharedArrayBuffer, which needs the page to be cross-origin isolated.
const isolated = () => typeof window !== 'undefined' && window.crossOriginIsolated;

/** Follows the shown position while on: a stored Lichess cloud evaluation when one is deep enough, else local Stockfish. */
export function useLiveEngine(fen: string, start = false) {
  const [on, setOn] = useState(start);
  const [settings, setSettings] = useState<EngineSettings>({ ...ENGINE_DEFAULTS, cloud: false }); // nothing is asked online until the saved switch has been read
  const [more, setMore] = useState(0); // presses of "+" since switching on
  const [live, setLive] = useState<{ fen: string; l: Live; source: Source } | null>(null);
  const [failed, setFailed] = useState(false);
  const engine = useRef<{ e: Engine; built: EngineSettings } | null>(null);

  const stop = () => { engine.current?.e.terminate(); engine.current = null; };
  useEffect(() => { void getEngine().then(setSettings); return stop; }, []); // the cleanup also runs on <Activity> hide

  const game = new Chess(fen);
  const over = game.isGameOver();
  const want = Math.min(settings.lines, game.moves().length);

  useEffect(() => {
    if (!on || over) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = limitOf(settings, more);
    const local = () => {
      const b = engine.current?.built;
      // threads, memory and line count are fixed when the engine starts
      if (!b || b.threads !== settings.threads || b.hash !== settings.hash || b.lines !== settings.lines) stop();
      if (!engine.current) {
        const e = new Engine(new Worker(pickEngineFile(isolated())));
        if (isolated()) e.setOption('Threads', settings.threads);
        e.setOption('Hash', settings.hash);
        e.setOption('MultiPV', settings.lines);
        engine.current = { e, built: settings };
      }
      // info lines arrive many times a second; show them at most every 150ms
      let latest: Live | null = null;
      const flush = () => { timer = undefined; if (latest && !cancelled) setLive({ fen, l: latest, source: 'local' }); };
      engine.current.e.watch(fen, limit, (l) => { latest = l; timer ??= setTimeout(flush, 150); })
        .then(() => { clearTimeout(timer); flush(); })
        .catch((err: Error) => {
          clearTimeout(timer);
          if (err.message === 'superseded' || err.message === 'terminated' || cancelled) return;
          stop();
          setFailed(true);
        });
    };
    if (!settings.cloud) local();
    else void cloudEval(fen, settings.lines).then((c) => {
      if (cancelled) return;
      if (c && c.lines.length >= want && ('movetime' in limit || c.depth >= limit.depth)) setLive({ fen, l: c, source: 'cloud' });
      else local();
    });
    return () => { cancelled = true; clearTimeout(timer); engine.current?.e.halt(); };
  }, [on, fen, settings, more, over, want]);

  const toggle = () => {
    if (on) stop();
    setFailed(false);
    setMore(0);
    setOn(!on);
  };
  const change = (s: EngineSettings) => { setSettings(s); setMore(0); void setEngine(s); };
  const shown = on && live?.fen === fen ? live : null;
  return { on, toggle, live: shown?.l ?? null, source: shown?.source, failed, over: on && over, settings, change, limit: limitOf(settings, more), deeper: () => setMore((m) => m + 1) };
}

export default function EnginePanel({ fen, engine }: { fen: string; engine: ReturnType<typeof useLiveEngine> }) {
  const t = useT();
  const { on, toggle, live, failed, settings: s, change, limit } = engine;
  const set = <K extends keyof EngineSettings>(k: K) => (e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) =>
    change({ ...s, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : Number(e.target.value) });
  const cores = typeof navigator === 'undefined' ? 1 : Math.max(1, (navigator.hardwareConcurrency || 2) - 1);
  const status = !live ? t('review.engine.starting')
    : engine.source === 'cloud' ? t('review.engine.cloud', { depth: live.depth })
    : 'depth' in limit ? t('review.engine.depth', { depth: live.depth, max: limit.depth })
    : t('review.engine.depthTime', { depth: live.depth, s: limit.movetime / 1000 });
  return (
    <section aria-labelledby="engine-h" data-testid="engine-panel" className="border-t-[1.5px] border-ink pt-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="engine-h" className="font-medium">{t('review.engine.title')}</h2>
        <div className="flex items-center gap-2">
          {on && !failed && !engine.over && <>
            <span data-testid="engine-depth" className="text-sm tabular-nums text-ink-soft">{status}</span>
            <Button className="min-w-11 !px-0" aria-label={t('review.engine.deeper')} title={t('review.engine.deeper')} onClick={engine.deeper}>
              <span aria-hidden="true" className="text-title leading-none">+</span>
            </Button>
          </>}
          <Popover name={t('review.engine.settings')} title={t('review.engine.settings')} close={t('review.engine.done')} className="min-w-11 !px-0"
            label={<svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
              <path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>}>
            <div className="text-sm" data-testid="engine-settings">
              <div className="grid grid-cols-2 gap-4">
                <Field label={t('review.engine.lines')}>
                  <select value={s.lines} onChange={set('lines')}>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select>
                </Field>
                <Field label={t('review.engine.searchDepth')}>
                  <select value={s.depth} onChange={set('depth')} disabled={s.seconds > 0}>{[12, 16, 18, 20, 22, 24, 26, 30, 35, 40].map((n) => <option key={n}>{n}</option>)}</select>
                </Field>
                <Field label={t('review.engine.time')}>
                  <select value={s.seconds} onChange={set('seconds')}>{SECONDS.map((n) => <option key={n} value={n}>{n ? t('review.engine.seconds', { s: n }) : t('review.engine.byDepth')}</option>)}</select>
                </Field>
                <Field label={t('review.engine.threads')} hint={isolated() ? undefined : t('review.engine.oneThread')}>
                  <select value={isolated() ? s.threads : 1} onChange={set('threads')} disabled={!isolated()}>
                    {Array.from({ length: Math.max(cores, s.threads) }, (_, i) => i + 1).map((n) => <option key={n}>{n}</option>)}
                  </select>
                </Field>
                <Field label={t('review.engine.memory')}>
                  <select value={s.hash} onChange={set('hash')}>{HASH_MB.map((n) => <option key={n} value={n}>{t('review.engine.mb', { n })}</option>)}</select>
                </Field>
              </div>
              <label className="flex min-h-11 items-start gap-3 pt-1">
                <input type="checkbox" className="mt-1 size-4 shrink-0" checked={s.cloud} onChange={set('cloud')} />
                <span>{t('review.engine.useCloud')}<span className="block text-ink-soft">{t('review.engine.cloudNote')}</span></span>
              </label>
            </div>
          </Popover>
          <Button onClick={toggle}>{t(on ? 'review.engine.off' : 'review.engine.on')}</Button>
        </div>
      </div>
      {on && (
        <div className="mt-3 min-h-[4.5rem] text-sm">
          {failed ? <p role="alert" className="text-danger">{t('review.engine.failed')}</p>
            : engine.over ? <p className="text-ink-soft">{t('review.engine.over')}</p>
            : (
              <ol data-testid="engine-lines" className="space-y-1">
                {live?.lines.map((ln, i) => (
                  <li key={i} className="flex gap-3">
                    <span className={`w-14 shrink-0 font-num text-lg leading-6 font-bold ${i === 0 ? '' : 'text-ink-soft'}`}>{formatScore(ln.score)}</span>
                    <San dir="ltr" className="min-w-0">{pvSan(fen, ln.pv)}</San>
                  </li>
                ))}
              </ol>
            )}
        </div>
      )}
    </section>
  );
}
