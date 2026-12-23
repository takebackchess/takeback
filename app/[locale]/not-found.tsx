import { PageHeader } from '@/components/ui';
import Link from '@/components/LocaleLink';
import { getT } from '@/lib/i18n/server';
import Joke from '@/components/coach/Joke';
import { Messages } from '@/components/i18n/Messages';
import { notFoundMetadata } from '@/lib/seo';

export const generateMetadata = notFoundMetadata;

export default async function NotFound() {
  const t = await getT();
  return (
    <Messages route="home">
      <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
        <PageHeader art="missing" title={t('notFound.title')} lead={t('notFound.text')} />
        <div className="mt-8 max-w-[36rem] space-y-4">
          <p><Link className="link" href="/">{t('notFound.home')}</Link></p>
          <Joke at="404" />
        </div>
      </main>
    </Messages>
  );
}
