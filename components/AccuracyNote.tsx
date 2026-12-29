'use client';

import { useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { Button } from '@/components/ui';
import { RECOUNT_KEY } from '@/lib/games';

/** Says once why every accuracy went down: only where games had been counted the old way (freshAccuracy, lib/games.ts).
 *  Mount it after the games are read, on the client: it looks once. */
export default function AccuracyNote() {
  const t = useT();
  const [on, setOn] = useState(() => { try { return localStorage.getItem(RECOUNT_KEY) === 'new'; } catch { return false; } });
  if (!on) return null;
  const seen = () => { try { localStorage.setItem(RECOUNT_KEY, 'seen'); } catch {} setOn(false); };
  return (
    <div role="status" data-testid="accuracy-note" className="mt-4 flex flex-wrap items-center gap-x-4">
      <p>{t('accuracy.stricter')}</p>
      <Button variant="quiet" onClick={seen}>{t('guide.gotIt')}</Button>
    </div>
  );
}
