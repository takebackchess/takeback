import { Suspense } from 'react';
import { PageHeader } from '@/components/ui';
import FeedbackForm from '@/components/feedback/FeedbackForm';
import { getT } from '@/lib/i18n/server';
import { unlistedMetadata } from '@/lib/seo';

export const generateMetadata = () => unlistedMetadata('/feedback', 'feedback.title', 'feedback.meta');

export default async function FeedbackPage() {
  const t = await getT();
  return (
    <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <PageHeader art="feedback" title={t('feedback.title')} lead={t('feedback.lead')} />
      {/* useSearchParams is request data: Suspense, so the page around it still prerenders */}
      <Suspense fallback={null}><FeedbackForm /></Suspense>
    </main>
  );
}
