import { pageMetadata } from '@/lib/seo';
import { Messages } from '@/components/i18n/Messages';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/games', 'games.title', 'games.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/games'>) {
  return <Messages route="games">{children}</Messages>;
}
