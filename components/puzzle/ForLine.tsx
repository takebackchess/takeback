'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useT } from '@/components/i18n/I18nProvider';
import { forTag } from '@/lib/puzzles/targets';

function Line({ row }: { row?: boolean }) {
  const t = useT();
  const tag = forTag(useSearchParams().get('for'));
  return tag && (
    <p data-testid="puzzle-for" className={`text-sm ${row ? 'for-line max-w-none basis-full' : ''}`}><strong className="font-semibold">{t('puzzles.for', { tag: t(`tag.${tag}`) })}</strong> {t(`puzzles.for.${tag}`)}</p>
  );
}

/** Why you are on this page, when a pattern of yours led here (?for=<tag>, lib/puzzles/targets.ts trainHref): its name
 *  and what to look for, one line above the board: beside the title, or `row`, a row of its own under it. */
export default function ForLine({ row }: { row?: boolean }) {
  return <Suspense fallback={null}><Line row={row} /></Suspense>;
}
