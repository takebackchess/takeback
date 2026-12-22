import { pageMetadata } from '@/lib/seo';
import { Messages } from '@/components/i18n/Messages';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/report', 'report.title', 'report.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/report'>) {
  return <Messages route="report">{children}</Messages>;
}
