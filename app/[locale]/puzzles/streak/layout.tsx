import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/streak', 'puzzles.runTitle.streak', 'puzzles.rules.streak');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/streak'>) {
  return children;
}
