import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/repertoire/gaps', 'puzzles.gaps.title', 'puzzles.gaps.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/repertoire/gaps'>) {
  return children;
}
