import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/profile/patterns', 'profile.patterns.title', 'profile.patterns.lead');

export default function Layout({ children }: LayoutProps<'/[locale]/profile/patterns'>) {
  return children;
}
