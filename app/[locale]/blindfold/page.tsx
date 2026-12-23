'use client';

import { Fragment, useEffect, useState } from 'react';
import Link from '@/components/LocaleLink';
import { currentStage, STAGES, stageNumber, type Stage } from '@/lib/blindfold/stages';
import type { BlindfoldRunRow } from '@/lib/types';
import { MAIN, useSpeech } from './shared';
import { ButtonLink, PageHeader, SectionHead } from '@/components/ui';
import { RESULT_CELL, ROW_LINK } from '@/components/ui/Sheet';
import { useT } from '@/components/i18n/I18nProvider';
import DrillBoard from '@/components/blindfold/DrillBoard';
import { OttoSays } from '@/components/mascot/OttoSays';
import CoachTip from '@/components/coach/CoachTip';
import { db } from '@/lib/db';

const GROUPS = ['board', 'position', 'play'] as const;

/** A stage's cell, as on the wall chart: 1 passed (or a game won), a half tried, empty not tried. */
const mark = (runs: BlindfoldRunRow[]) => (runs.some((r) => r.result === 'pass' || r.result === 'win') ? '1' : runs.length ? '½' : '');

export default function PathPage() {
  const [runs, setRuns] = useState<BlindfoldRunRow[]>();
  const { toggles } = useSpeech();
  const t = useT();
  useEffect(() => {
    let alive = true;
    db.blindfoldRuns.toArray().then((r) => alive && setRuns(r), () => alive && setRuns([]));
    return () => { alive = false; };
  }, []);
  const here = currentStage(runs ?? []);

  function row(s: Stage) {
    const mine = runs?.filter((r) => r.level === s.id) ?? [];
    const now = !!runs && s.id === here.id;
    const cell = mark(mine);
    const passes = mine.filter((r) => r.result === 'pass' || r.result === 'win').length;
    return (
      <li key={s.id} aria-current={now ? 'step' : undefined}
        className={`relative flex items-center gap-4 px-2 pb-1 pt-3 sm:py-3 ${now ? 'bg-now text-on-now [--ink-soft:var(--on-now)] [--ink:var(--on-now)]' : 'hover:bg-surface-2 focus-within:bg-surface-2'}`}>
        <span aria-hidden="true" className="w-8 shrink-0 font-num text-section font-bold">{stageNumber(s.slug)}</span>
        <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[minmax(0,1fr)_11rem] sm:items-center sm:gap-x-6">
          <div className="min-w-0">
            <h4 className="text-title font-semibold"><Link href={s.href} className={ROW_LINK}>{t(`blindfold.stage.${s.slug}.name`)}</Link></h4>
            <p className="max-w-[40rem] text-ink-soft">{t(`blindfold.stage.${s.slug}.about`)}</p>
          </div>
          {/* a line of its own on a phone, kept free before the data so the rows hold still */}
          <p className="min-h-[1.375rem] text-sm tabular-nums text-ink-soft sm:text-end">{mine.length > 0 && t('blindfold.stats', { runs: mine.length, passes })}</p>
        </div>
        <span className={`${RESULT_CELL} flex size-11 shrink-0 items-center justify-center ${now ? 'bg-transparent' : ''}`}>
          <span aria-hidden="true">{cell}</span>
          {runs && <span className="sr-only">{t(cell === '1' ? 'blindfold.cell.passed' : cell ? 'blindfold.cell.tried' : 'blindfold.cell.none')}</span>}
        </span>
      </li>
    );
  }

  return (
    <main className={MAIN}>
      <PageHeader art="blindfold" title={t('blindfold.title')} lead={t('blindfold.intro')} actions={
        <ButtonLink variant="primary" href={here.href}>{t(runs?.length ? 'blindfold.continue' : 'blindfold.begin', { n: stageNumber(here.slug) })}</ButtonLink>
      } />
      <div className="mb-10 grid gap-x-12 gap-y-6 lg:grid-cols-2">
        <section aria-labelledby="good-h" className="space-y-1">
          <h2 id="good-h" className="text-title font-semibold">{t('blindfold.goodFor')}</h2>
          <p className="max-w-[40rem]">{t('blindfold.goodForText')}</p>
        </section>
        <section aria-labelledby="practise-h" className="space-y-1">
          <h2 id="practise-h" className="text-title font-semibold">{t('blindfold.practise')}</h2>
          <OttoSays pose="band">{t('blindfold.practiseText')}</OttoSays>
        </section>
      </div>
      <section aria-labelledby="path-h">
        <h2 id="path-h" className="sr-only">{t('blindfold.path')}</h2>
        {GROUPS.map((g) => (
          <Fragment key={g}>
            <h3 className="border-t-2 border-ink px-2 pb-2 pt-4 text-title font-semibold">{t(`blindfold.group.${g}`)}</h3>
            <ol className="divide-y divide-rule-soft border-t border-rule-soft pb-4">
              {STAGES.filter((s) => s.group === g).map(row)}
            </ol>
          </Fragment>
        ))}
        <div className="border-t-2 border-ink pt-3 text-ink-soft"><p>{t('blindfold.pathNote')}</p></div>
      </section>
      <section aria-labelledby="method-h" className="c-boxed mt-14">
        <SectionHead id="method-h">{t('blindfold.method')}</SectionHead>
        <div className="mt-3 grid gap-x-12 gap-y-6 lg:grid-cols-2">
          <div className="max-w-[40rem] space-y-3">
            <p>{t('blindfold.methodSight')}</p>
            <p>{t('blindfold.methodStudy')}</p>
          </div>
          <div className="max-w-[40rem] space-y-3">
            <p>{t('blindfold.methodAids')}</p>
            {/* the stroke stays while the board under it goes: the course in four pictures */}
            <div className="grid grid-cols-4 gap-3">
              {([2, 2, 1, 0] as const).map((aid, i) => <DrillBoard key={i} aid={aid} label={t(`blindfold.fade.${i as 0 | 1 | 2 | 3}`)} pieces={i ? {} : { b1: 'wb', h7: 'bp' }} lines={[['b1', 'h7']]} />)}
            </div>
          </div>
        </div>
      </section>
      <section aria-labelledby="peeks-h" className="mt-14 max-w-[40rem] space-y-3">
        <SectionHead id="peeks-h">{t('blindfold.peeksTitle')}</SectionHead>
        <p>{t('blindfold.peeksBody')}</p>
      </section>
      <div className="mt-8">{toggles}</div>
      <CoachTip area="blindfold" />
    </main>
  );
}
