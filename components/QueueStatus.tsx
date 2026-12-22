'use client';

import { useEffect, useState } from 'react';
import { queue, type QueueState } from '@/lib/analysis/queue';
import { useT } from '@/components/i18n/I18nProvider';

// W29: the whole run's progress, the games done and the current one's share, not the current game's alone.
// shortcut: a game's deep pass counts as its last fifth, so the figure never steps back; measure it if it reads off
const share = (s: QueueState) => (s.phase === 'deep' ? 0.8 + (0.2 * s.done) / s.total : (0.8 * s.done) / s.total);
const overall = (s: QueueState) => Math.min(100, Math.floor((100 * (s.finished + share(s))) / Math.max(1, s.finished + s.pending)));

export default function QueueStatus() {
  const [s, setS] = useState<QueueState | null>(null);
  const t = useT();
  useEffect(() => {
    void queue.start(); // resume after a reload; no-op when nothing is pending
    return queue.subscribe(setS);
  }, []);
  // start() reports 'running' before the queue has read the database; showing that flashes a line into the nav
  if (!s || (s.status !== 'error' && s.pending === 0 && !(s.light && s.status !== 'idle'))) return null;
  // a re-tagged game's deep pass alone: one quiet line, no count, no time left, no "keep this tab open"
  const quiet = s.light && s.status !== 'error';
  const label =
    s.status === 'error' ? t('queue.error', { error: s.error ?? t('queue.unknown') })
    : quiet ? t('queue.light')
    : s.status === 'paused' ? t('queue.paused', { pending: s.pending })
    : s.status === 'running' ? (s.total > 0
      ? t(s.phase === 'deep' ? 'queue.deep' : 'queue.running', { game: s.finished + 1, games: s.finished + s.pending, pct: overall(s) })
      : t('queue.runningNoTotal', { game: s.finished + 1, games: s.finished + s.pending }))
    : t('queue.waiting', { pending: s.pending });
  // after the first game of a run: the games left (the current one half done, on average) times the average so far
  const min = s.status === 'running' && s.msPerGame ? Math.max(1, Math.round((s.msPerGame * (s.pending - 0.5)) / 60_000)) : 0;
  return (
    <span role="status" className="text-sm" data-testid="queue-status">
      {/* analysis runs in this tab: closing it stops the queue until the next visit */}
      {label}{s.status === 'running' && !quiet && `, ${min > 0 ? t('queue.keepOpenLeft', { min }) : t('queue.keepOpen')}`}{' '}
      {s.status === 'running' && <button className="link" onClick={() => queue.pause()}>{t('queue.pause')}</button>}
      {s.status === 'error' && <button className="link" onClick={() => void queue.start()}>{t('queue.retry')}</button>}
      {s.status === 'paused' && <button className="link" onClick={() => queue.resume()}>{t('queue.resume')}</button>}
    </span>
  );
}
