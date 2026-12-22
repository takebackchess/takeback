import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/threat', 'puzzles.threat.title', 'puzzles.threat.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/threat'>) {
  return children;
}
