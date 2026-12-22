import type { ReactNode } from 'react';

// Every top-level page opens with this: the headline (sentence case), one lead line, the page's own actions, then
// one rule (.rule-double, now a single 1px line).
export function PageHeader({ title, lead, actions, id }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <header className="rule-double mb-8 flex pb-5 flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 id={id} className="text-headline font-semibold">{title}</h1>
        {lead && <p className="mt-2 max-w-[40rem] text-ink-soft">{lead}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-x-5 gap-y-3">{actions}</div>}
    </header>
  );
}
