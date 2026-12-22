import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/positional', 'puzzles.positional.title', 'puzzles.positional.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/positional'>) {
  return children;
}
