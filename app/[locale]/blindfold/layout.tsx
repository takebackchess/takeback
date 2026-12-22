import { pageMetadata } from '@/lib/seo';
import { Messages } from '@/components/i18n/Messages';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/blindfold', 'blindfold.title', 'blindfold.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/blindfold'>) {
  return <Messages route="blindfold">{children}</Messages>;
}
