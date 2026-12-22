import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/clock', 'puzzles.clock.title', 'puzzles.clock.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/clock'>) {
  return children;
}
