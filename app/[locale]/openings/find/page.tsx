import { Suspense } from 'react';
import FindOpening from '@/components/openings/FindOpening';
import type { Words } from '@/components/openings/TryThree';
import ResetOnHide from '@/components/ResetOnHide';
import { Placeholder } from '@/components/ui';
import { getLocale, getT } from '@/lib/i18n/server';
import { GUIDES, loadGuide } from '@/lib/openings/guides';
import { pageMetadata } from '@/lib/seo';

export const generateMetadata = () => pageMetadata('/openings/find', 'openings.find.title', 'openings.find.door');

export default async function FindPage() {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const words = Object.fromEntries(await Promise.all(GUIDES.map(async (g) => { const { name, suits } = await loadGuide(locale, g.id); return [g.id, { name, suits }]; }))) as Words;
  return (
    <main className="overflow-x-clip px-4 pb-16 pt-6 sm:px-6">
      <Suspense fallback={<Placeholder label={t('puzzles.loading')} className="h-96" />}><ResetOnHide><FindOpening words={words} /></ResetOnHide></Suspense>
    </main>
  );
}
