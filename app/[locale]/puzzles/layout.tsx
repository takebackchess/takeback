import { pageMetadata } from '@/lib/seo';
import { Messages } from '@/components/i18n/Messages';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles', 'puzzles.title', 'puzzles.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles'>) {
  return <Messages route="puzzles">{children}</Messages>;
}
