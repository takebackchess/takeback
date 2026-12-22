import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/compare', 'puzzles.compare.title', 'puzzles.compare.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/compare'>) {
  return children;
}
