import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/race', 'puzzles.runTitle.race', 'puzzles.rules.race');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/race'>) {
  return children;
}
