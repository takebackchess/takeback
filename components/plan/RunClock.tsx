'use client';

import { useEffect, useRef, useState, type RefObject, type CSSProperties } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { addWorkTime, deviceId, IDLE_MS, USED } from '@/lib/plan/clock';
import { isOver, partAt } from '@/lib/plan/run';
import type { Run } from '@/lib/plan/session';

const SAVE = 10_000;

/** The session's clock: it runs while the page is in view and used, and is kept every few seconds.
 *  The same minutes go to the week, so the two never disagree. */
export function RunClock({ run, ms, save, onOver, onStop }: { run: Run; ms: RefObject<number>; save: () => void; onOver: () => void; onStop: () => void }) {
  const t = useT();
  const [now, setNow] = useState(run.ms), [idle, setIdle] = useState(false);
  const calls = useRef({ save, onOver });
  useEffect(() => { calls.current = { save, onOver }; });
  const { minutes, extra } = run, count = run.parts.length;

  useEffect(() => {
    let last = Date.now(), used = last, kept = last, fresh = 0; // fresh: not yet added to the week
    const keep = () => {
      calls.current.save();
      if (fresh > 0) addWorkTime(fresh, Date.now(), deviceId()).catch(() => {}); // lost: a few seconds of the week
      fresh = 0;
    };
    const use = () => { used = Date.now(); setIdle(false); };
    const seen = () => { last = used = Date.now(); if (document.hidden) keep(); };
    const id = setInterval(() => {
      const at = Date.now(), passed = Math.min(at - last, 2000);
      last = at;
      if (document.hidden) return;
      if (at - used > IDLE_MS) return setIdle(true);
      ms.current += passed;
      fresh += passed;
      setNow(ms.current);
      if (isOver(ms.current, { minutes, extra })) calls.current.onOver();
      if (at - kept >= SAVE) { kept = at; keep(); }
    }, 1000);
    document.addEventListener('visibilitychange', seen);
    for (const e of USED) window.addEventListener(e, use, { capture: true, passive: true });
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', seen);
      for (const e of USED) window.removeEventListener(e, use, true);
      keep();
    };
  }, [ms, minutes, extra]);

  const total = minutes + extra, over = isOver(now, run), part = partAt(now, run, count);
  const ended = t('plan.run.over', { minutes: total }), last = t('plan.run.last'), paused = t('plan.run.paused');
  return (
    <section className="c-plan-clock" data-testid="run-clock">
      <b className="c-plan-room" data-room={t('plan.run.time', { done: total, minutes: total })}><span>{t('plan.run.time', { done: Math.min(total, Math.floor(now / 60_000)), minutes: total })}</span></b>
      {/* the messages stand where the bar is, and the longest always has its room: nothing on the page moves under a tap */}
      <div className="c-plan-room" data-room={`${ended} ${last}`} data-room-too={paused}>
        <span aria-hidden="true" className="c-plan-bar" data-off={over || idle || undefined}>
          {run.parts.map((_, i) => <i key={i} data-s={over ? 'done' : i === part ? 'now' : i < part || now >= minutes * 60_000 ? 'done' : undefined}
            style={{ '--f': `${Math.min(1, Math.max(0, now / (minutes * 60_000) * count - i)) * 100}%` } as CSSProperties} />)}
        </span>
        <p role="status">{over ? <><b>{ended}</b> {last}</> : idle && paused}</p>
      </div>
      <button type="button" data-stop="" className="link min-h-11 cursor-pointer" onClick={onStop}>{t('plan.run.stop')}</button>
    </section>
  );
}
