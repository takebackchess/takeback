'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { localeHref } from '@/lib/i18n/config';
import { fenMove } from '@/lib/openings/leftFile';
import { practiseHref, repairLine, type Repair } from '@/lib/openings/repair';
import { figurines } from '@/components/chess/San';

/** Opening repair's one action (lib/openings/repair.ts repairLine): the line goes into your file, then its drill opens. */
export default function RepairButton({ r }: { r: Repair }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = () => {
    setBusy(true);
    repairLine(r, t('puzzles.rep.added')).then(() => { setBusy(false); router.push(localeHref(locale, practiseHref(r.id))); }, (e) => {
      const m = (e as Error).message;
      setBusy(false);
      setError(m === 'total' ? t('puzzles.rep.book.total') : m === 'size' ? t('puzzles.rep.addedFull') : t('puzzles.rep.book.failed', { error: m }));
    });
  };
  return (
    <>
      <Button data-testid="repair-add" disabled={busy} onClick={go}>
        {r.file ? t('review.repair.practise') : figurines(t('puzzles.rep.fix.add', { move: fenMove(r.fen, r.san) }))}
      </Button>
      {error && <p role="alert" className="text-sm">{error}</p>}
    </>
  );
}
