import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/profile/thinking', 'profile.thinking.title', 'profile.thinking.lead');

export default function Layout({ children }: LayoutProps<'/[locale]/profile/thinking'>) {
  return children;
}
