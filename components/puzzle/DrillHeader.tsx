'use client';

import { useState, type ReactNode } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import ForLine from './ForLine';

/** The head of a page with a board to solve on: PageHeader's title, lead and rule in one low row, so the whole board,
 *  its caption and the move box fit the first screen (globals.css .head-compact sizes the board to what is left). On a
 *  phone the lead waits behind "How it works" in the title's row, and the board starts right under it. */
export default function DrillHeader({ title, lead, actions, id }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; id?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <header className="rule-double head-compact mb-4 flex min-h-11 flex-wrap items-center gap-x-5 pb-2">
      <h1 id={id} className="text-section font-semibold">{title}</h1>
      {lead && (
        <>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="ms-auto min-h-11 text-sm link sm:hidden">{t('puzzles.how')}</button>
          <p className={`min-w-0 max-w-[68rem] flex-1 text-sm text-ink-soft max-sm:basis-full max-sm:pb-1 ${open ? '' : 'max-sm:hidden'}`}>{lead}</p>
        </>
      )}
      {!lead && <ForLine />}
      {actions && <div className="ms-auto flex flex-wrap items-center gap-x-5">{actions}</div>}
      {lead && <ForLine row />}
    </header>
  );
}
