import { pageMetadata } from '@/lib/seo';
import { Messages } from '@/components/i18n/Messages';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/profile', 'profile.title', 'profile.lead');

export default function Layout({ children }: LayoutProps<'/[locale]/profile'>) {
  return <Messages route="profile">{children}</Messages>;
}
