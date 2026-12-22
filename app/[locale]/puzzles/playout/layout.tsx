import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/playout', 'puzzles.playout.title', 'puzzles.playout.intro');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/playout'>) {
  return children;
}
