'use client';

import type { ReactNode } from 'react';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { Otto, type OttoPose } from './Otto';

/** Otto beside one or two sentences, for where someone is new to a page or a method (one a screen; never on a result, an
 *  error or beside a position being solved). Otto stands on the ink rule under the words. `action`: a link or button.
 *  Without Otto (switched off in Settings, or pose null: the page has another one) only the words are left, no rule;
 *  `about`: the words introduce Otto, so they go too. */
export function OttoSays({ children, action, pose = 'look', about = false, className = '' }: { children: ReactNode; action?: ReactNode; pose?: OttoPose | null; about?: boolean; className?: string }) {
  const { otto } = usePrefs();
  const here = otto && pose;
  if (about && !here) return null;
  return (
    <div data-testid="otto-says" className={`${here ? 'flex items-end gap-4 border-b-[1.5px] border-ink sm:gap-5' : ''} ${className}`.trim()}>
      {here && <Otto pose={pose} className="size-20" />}
      <div className={`flex min-w-0 flex-1 flex-wrap items-center gap-x-10 gap-y-1 self-center ${here ? 'py-3' : ''}`}>
        <div className="max-w-[44rem] text-pretty">{children}</div>
        {action && <div className="flex flex-wrap items-center gap-x-5">{action}</div>}
      </div>
    </div>
  );
}
