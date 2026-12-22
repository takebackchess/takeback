import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/endgames', 'puzzles.endgames.title', 'puzzles.endgames.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/endgames'>) {
  return children;
}
