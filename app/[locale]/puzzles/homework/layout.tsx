import { unlistedMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => unlistedMetadata('/puzzles/homework', 'puzzles.homework', 'puzzles.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/homework'>) {
  return children;
}
