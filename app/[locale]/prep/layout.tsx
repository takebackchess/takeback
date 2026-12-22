import { pageMetadata } from '@/lib/seo';
import { Messages } from '@/components/i18n/Messages';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/prep', 'prep.title', 'prep.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/prep'>) {
  return <Messages route="prep">{children}</Messages>;
}
