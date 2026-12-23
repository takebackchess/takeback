import Link from '@/components/LocaleLink';
import { PageHeader } from '@/components/ui';
import OpeningGaps from '@/components/masters/OpeningGaps';
import GuessCard from '@/components/masters/GuessCard';
import LessonsCard from '@/components/masters/LessonsCard';
import { getT } from '@/lib/i18n/server';
import { rich } from '@/lib/i18n/t';
import CoachTip from '@/components/coach/CoachTip';
import { pageMetadata } from '@/lib/seo';

export const generateMetadata = () => pageMetadata('/masters', 'masters.title', 'masters.meta');

export default async function MastersPage() {
  const t = await getT();
  return (
    <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <PageHeader art="masters" title={t('masters.title')} lead={t('masters.intro')} />
      <div className="space-y-12">
        <LessonsCard />
        {/* no stretch, so a long gaps list doesn't drag the other down */}
        <div className="grid items-start gap-x-8 gap-y-12 md:grid-cols-2">
          <GuessCard />
          <OpeningGaps />
        </div>
      </div>
      {/* one plain line, no box: master moves need nothing, so a "Lichess token" box here suggested they did */}
      <p data-testid="masters-token-note" className="mt-16 max-w-[40rem] text-ink-soft">{rich(t('masters.token.moved'), { link: (s) => <Link className="link" href="/settings#token-h">{s}</Link> })}</p>
      <CoachTip area="masters" />
    </main>
  );
}
