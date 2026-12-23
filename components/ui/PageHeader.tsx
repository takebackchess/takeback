import type { ReactNode } from 'react';
import HeadArt from '@/components/comic/HeadArt';
import type { Head } from '@/lib/comic/heads';

// Every top-level page opens with this title card: the headline (sentence case), one lead line, the page's own actions,
// and `art`, the page's drawing.
export function PageHeader({ title, lead, actions, id, art }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; id?: string; art?: Head }) {
  return (
    <header className="rule-double c-head mb-8 flex pb-5 flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 id={id} className="text-headline font-semibold">{title}</h1>
        {lead && <p className="mt-2 max-w-[40rem] text-ink-soft">{lead}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-x-5 gap-y-3 sm:ms-auto">{actions}</div>}
      {art && <HeadArt art={art} />}
    </header>
  );
}
