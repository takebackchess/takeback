import Link from '@/components/LocaleLink';
import { GuideProgress, Loop, WeekList } from '@/components/guide/FirstWeek';
import { PageHeader, SectionHead } from '@/components/ui';
import { LOOP, QUESTIONS, type Feature } from '@/lib/guide';
import { getT } from '@/lib/i18n/server';
import { rich } from '@/lib/i18n/t';
import { pageMetadata } from '@/lib/seo';

export const generateMetadata = () => pageMetadata('/guide', 'guide.title', 'guide.lead');

const FOLD = 'min-h-11 cursor-pointer content-center py-1.5 text-title font-bold hover:underline';

// Something to look at, not to read: the loop as one drawing, the first week with a picture and a button for each step,
// then folded: the questions people ask, and every page by step of the loop (lib/guide.ts). A server page; what this
// device has done (the ticks, "You are here") is read by the client pieces after the first paint.
export default async function GuidePage() {
  const t = await getT();
  const row = (f: Feature) => (
    <li key={f.id} className="grid gap-x-10 border-t border-rule-soft pb-3 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:pb-0">
      <div>{f.href ? <Link href={f.href} className="inline-flex min-h-11 items-center link">{t(f.name)}</Link> : <span className="inline-flex min-h-11 items-center font-bold">{t(f.name)}</span>}</div>
      <p className="max-w-[44rem] text-ink-soft md:py-2.5">{t(f.text)}</p>
    </li>
  );
  return (
    <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <PageHeader art="guide" title={t('guide.title')} lead={t('guide.lead')} />
      <GuideProgress>
        <section aria-labelledby="loop-h">
          <SectionHead id="loop-h" className="max-lg:mb-4">{t('guide.loop.title')}</SectionHead>
          <Loop />
        </section>
        <section aria-labelledby="week-h" className="mt-14">
          <SectionHead id="week-h">{t('guide.week.title')}</SectionHead>
          <p className="mt-1 max-w-[40rem] text-ink-soft">{t('guide.week.order')}</p>
          <WeekList />
        </section>
      </GuideProgress>
      <section aria-labelledby="questions-h" className="mt-10">
        <SectionHead id="questions-h">{t('guide.q.title')}</SectionHead>
        <div data-testid="guide-questions" className="mt-3 border-y-[1.5px] border-ink">
          {QUESTIONS.map((q) => (
            <details key={q.id} className="border-t border-rule first:border-t-0">
              <summary className={FOLD}>{t(`guide.q.${q.id}`)}</summary>
              <p className="max-w-[44rem] pb-4 text-pretty">{rich(t(`guide.q.${q.id}.text`), { link: (s) => <Link href={q.href} className="link">{s}</Link> })}</p>
            </details>
          ))}
        </div>
      </section>
      <section aria-labelledby="pages-h" className="mt-14">
        <SectionHead id="pages-h">{t('guide.pages.title')}</SectionHead>
        <p className="mt-1 max-w-[40rem] text-ink-soft">{t('guide.pages.lead')}</p>
        <div data-testid="guide-pages" className="mt-3 border-y-[1.5px] border-ink">
          {LOOP.map((step) => (
            <details key={step.id} id={step.id} className="scroll-mt-16 border-t border-rule first:border-t-0">
              <summary className={FOLD}>{t(`guide.step.${step.id}`)}</summary>
              <p className="max-w-[44rem] pb-3">{t(`guide.step.${step.id}.text`)}</p>
              {step.groups.map((g) => (
                <div key={g.id} className="pb-5">
                  {g.id !== 'main' && <h3 id={`${step.id}-${g.id}`} className="font-bold">{t(`guide.group.${g.id}`)}</h3>}
                  <ul aria-labelledby={g.id !== 'main' ? `${step.id}-${g.id}` : undefined}>{g.features.map(row)}</ul>
                </div>
              ))}
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}
