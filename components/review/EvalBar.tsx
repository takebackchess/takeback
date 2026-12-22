'use client';

import { useT } from '@/components/i18n/I18nProvider';

// White's share light and Black's dark in both editions, as the eval graph (globals.css). White's share grows from
// White's side of the board: from the bottom, or from the top when the board is flipped.
export default function EvalBar({ win, flipped = false }: { win: number; flipped?: boolean }) {
  const w = Math.max(0, Math.min(100, win));
  const t = useT();
  return (
    <div dir="ltr" role="meter" aria-label={t('review.evalBar')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(w)} aria-valuetext={t('review.evalValue', { pct: Math.round(w) })}
      className="eval-ground min-h-24 w-4 shrink-0 overflow-hidden border border-rule">
      <div className={`absolute inset-x-0 border-ink bg-[var(--eval-white)] ${flipped ? 'top-0 border-b' : 'bottom-0 border-t'}`} style={{ height: `${w}%` }} />
    </div>
  );
}
