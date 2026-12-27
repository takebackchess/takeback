import Link from '@/components/LocaleLink';
import OfflineWorks from '@/components/puzzle/OfflineWorks';
import { PageHeader } from '@/components/ui';
import { getT } from '@/lib/i18n/server';
import { unlistedMetadata } from '@/lib/seo';

export const generateMetadata = () => unlistedMetadata('/offline', 'puzzles.offline.title', 'puzzles.offlinePage.text');

export default async function OfflinePage() {
  const t = await getT();
  return (
    // one column: the header's rule as wide as the list under it
    <main className="max-w-[39rem] px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <PageHeader title={t('puzzles.offline.title')} lead={t('puzzles.offlinePage.text')} />
      <p>
        <Link className="link" href="/puzzles">{t('puzzles.offlinePage.go')}</Link>
      </p>
      <section aria-labelledby="works-h" className="mt-10">
        <h2 id="works-h" className="group-head pb-1.5">{t('puzzles.offlinePage.works')}</h2>
        <OfflineWorks />
      </section>
    </main>
  );
}
