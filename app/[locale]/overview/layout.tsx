import { pageMetadata } from '@/lib/seo';
import { Messages } from '@/components/i18n/Messages';

export const generateMetadata = () => pageMetadata('/overview', 'nav.overview', 'overview.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/overview'>) {
  return <Messages route="overview">{children}</Messages>;
}
