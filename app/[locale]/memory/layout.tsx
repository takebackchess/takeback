import { pageMetadata } from '@/lib/seo';
import { Messages } from '@/components/i18n/Messages';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/memory', 'memory.title', 'memory.intro');

export default function Layout({ children }: LayoutProps<'/[locale]/memory'>) {
  return <Messages route="memory">{children}</Messages>;
}
