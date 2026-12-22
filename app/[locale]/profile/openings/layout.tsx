import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/profile/openings', 'profile.openings.title', 'profile.openings.lead');

export default function Layout({ children }: LayoutProps<'/[locale]/profile/openings'>) {
  return children;
}
