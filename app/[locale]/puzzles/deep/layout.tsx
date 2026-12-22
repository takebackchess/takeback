import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/deep', 'puzzles.deep.title', 'puzzles.deep.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/deep'>) {
  return children;
}
