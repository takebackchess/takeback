import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/judge', 'puzzles.judge.title', 'puzzles.judge.intro');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/judge'>) {
  return children;
}
