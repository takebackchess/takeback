'use client';

import type { ReactNode } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { ButtonLink } from '@/components/ui';
import { HEADS } from '@/lib/comic/heads';
import { PanelArt } from './Panel';

/** A drill with nothing in it yet: a panel still in pencil, why, and the way to fill it. `done`: worked through for now.
 *  With an `action` of its own it is ready, and drawn. */
export default function Blank({ children, done, action }: { children?: ReactNode; done?: boolean; action?: ReactNode }) {
  const t = useT();
  return (
    <div className="box c-blank">
      <div aria-hidden="true" className={`c-panel ${done || action ? '' : 'c-pencil'}`}><PanelArt p={HEADS.puzzles} /></div>
      <div className="flex flex-col items-start gap-4">
        {children && <p className="max-w-[40rem]">{children}</p>}
        {action ?? (!done && <ButtonLink variant="primary" href="/import">{t('comic.blank.import')}</ButtonLink>)}
      </div>
    </div>
  );
}
