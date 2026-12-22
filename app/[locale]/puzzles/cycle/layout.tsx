import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/cycle', 'puzzles.cycle.title', 'puzzles.cycle.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/cycle'>) {
  return children;
}
