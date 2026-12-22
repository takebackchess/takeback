import type { ReactNode } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { ButtonLink } from '@/components/ui';

/** One question about your thinking: the answer in a sentence, its figures, what its words mean, one thing to do, and
 *  every number behind it a step in. `open`: no answer yet, so the sentence says what it takes, in soft ink. */
export type Asked = { id: string /* the test id */; q: string; answer: ReactNode; figures?: ReactNode; means?: ReactNode;
  act: { href: string; label: string }; children?: ReactNode; open?: boolean };
export default function Question({ id, q, answer, figures, means, act, children, open, primary }: Asked & { primary?: boolean }) {
  const t = useT();
  return (
    <section aria-labelledby={`${id}-h`} data-testid={id} className="grid gap-x-10 gap-y-3 border-t-[1.5px] border-ink py-6 first:border-t-0 first:pt-0 lg:grid-cols-[17rem_minmax(0,1fr)] lg:py-8 lg:first:pt-0">
      <h2 id={`${id}-h`} className="font-display text-section font-bold text-balance">{q}</h2>
      <div className="min-w-0 space-y-4">
        <p data-testid={`${id}-answer`} className={`max-w-[40rem] ${open ? 'text-ink-soft' : 'text-title font-medium'}`}>{answer}</p>
        {figures && <div className="flex flex-wrap gap-x-10 gap-y-3">{figures}</div>}
        {means && <p className="max-w-[40rem] text-sm text-ink-soft">{means}</p>}
        <ButtonLink href={act.href} variant={primary ? 'primary' : 'secondary'}>{act.label}</ButtonLink>
        {children && <details>
          <summary className="min-h-11 cursor-pointer content-center text-ink-soft hover:text-ink">{t('profile.ask.numbers')}</summary>
          <div className="space-y-8 pt-2">{children}</div>
        </details>}
      </div>
    </section>
  );
}

/** A large figure with its words under it; `miss`: it counts what went wrong, so it is red. */
export function Figure({ value, label, miss }: { value: ReactNode; label: string; miss?: boolean }) {
  return (
    <p className="max-w-[12rem]">
      <span className={`block font-num text-[2.75rem] leading-none font-bold ${miss ? 'text-danger' : ''}`}>{value}</span>
      <span className="mt-1 block text-sm text-ink-soft">{label}</span>
    </p>
  );
}
