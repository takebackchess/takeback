'use client';

import { useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import { ButtonLink, SectionHead } from '@/components/ui';
import { byPointsLost, type OpeningRow } from '@/lib/openings';
import { guideFor } from '@/lib/openings/guides';
import { useOpeningNames } from './names';

const MAX = 3;

/** What to do about the openings in the table: the guide, and playing it out. The first rows of the table. */
export default function OpeningWork({ rows }: { rows: OpeningRow[] }) {
  const t = useT();
  const shown = byPointsLost(rows.filter((r) => r.name !== '?')).slice(0, MAX);
  const named = useOpeningNames();
  return (
    <section aria-labelledby="opening-work-h" data-testid="opening-work">
      <SectionHead id="opening-work-h">{t('openings.profile.title')}</SectionHead>
      <p className="mt-2 max-w-[40rem]">{t('openings.profile.lead')}</p>
      <ul className="mt-3 border-t-[1.5px] border-ink">
        {shown.map((r) => {
          const side = r.color === 'white' ? 'w' : 'b', guide = guideFor(r.name)?.id, name = named(r.name, shown.map((x) => x.name));
          const play = `/openings/play?${guide ? `opening=${guide}` : `own=${encodeURIComponent(r.name)}`}&side=${side}`;
          return (
            <li key={`${side} ${r.name}`} className="flex flex-wrap items-center gap-x-5 border-b border-rule-soft py-1">
              <span className="min-w-0 flex-1 basis-60"><span className="font-bold">{name}</span> <span className="text-ink-soft">{t(`openings.side.${side}`)}</span></span>
              <span className="flex gap-x-5">
                {guide && <Link href={`/openings/${guide}`} aria-label={`${t('openings.profile.guide')}: ${name}`} className="link min-h-11 content-center">{t('openings.profile.guide')}</Link>}
                <Link href={play} aria-label={`${t('openings.profile.play')}: ${name}`} className="link min-h-11 content-center">{t('openings.profile.play')}</Link>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2"><ButtonLink href="/openings/find">{t('openings.find.go')}</ButtonLink><Link href="/openings" className="link inline-block min-h-11 content-center">{t('openings.all')}</Link></p>
    </section>
  );
}
