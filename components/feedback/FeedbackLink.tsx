'use client';

import { usePathname } from 'next/navigation';
import Link from '@/components/LocaleLink';
import { useT } from '@/components/i18n/I18nProvider';
import { pageOf } from '@/lib/feedback';
import { splitLocale } from '@/lib/i18n/config';

/** The footer's way to /feedback, taking the page you are on with you. */
export default function FeedbackLink({ path }: { path?: string }) {
  const t = useT();
  return <Link className="underline" href={path ? `/feedback?from=${encodeURIComponent(pageOf(path))}` : '/feedback'}>{t('footer.feedback')}</Link>;
}

/** usePathname() is request data: rendered inside <Suspense>, with the plain link as its fallback. Not on /feedback
 *  itself: the form is right there. */
export function FeedbackLinkHere() {
  const [, path] = splitLocale(usePathname());
  return path === '/feedback' ? null : <FeedbackLink path={path} />;
}
