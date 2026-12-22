import { pageMetadata } from '@/lib/seo';
import { Messages } from '@/components/i18n/Messages';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/import', 'import.title', 'import.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/import'>) {
  return <Messages route="import">{children}</Messages>;
}
