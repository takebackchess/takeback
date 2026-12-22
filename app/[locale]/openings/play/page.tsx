import { Suspense } from 'react';
import PlayOpening from '@/components/openings/PlayOpening';
import ResetOnHide from '@/components/ResetOnHide';
import { Placeholder } from '@/components/ui';
import { getLocale, getT } from '@/lib/i18n/server';
import { GUIDES, loadGuide, type GuideId } from '@/lib/openings/guides';
import { pageMetadata } from '@/lib/seo';

export const generateMetadata = () => pageMetadata('/openings/play', 'openings.play.title', 'openings.play.lead');

export default async function PlayPage() {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const names = Object.fromEntries(await Promise.all(GUIDES.map(async (g) => [g.id, (await loadGuide(locale, g.id)).name]))) as Record<GuideId, string>;
  return (
    <main className="overflow-x-clip px-4 pb-16 pt-6 sm:px-6">
      <Suspense fallback={<Placeholder label={t('puzzles.loading')} className="h-96" />}><ResetOnHide><PlayOpening names={names} /></ResetOnHide></Suspense>
    </main>
  );
}
