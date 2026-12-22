import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/defence', 'puzzles.defence.title', 'puzzles.defence.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/defence'>) {
  return children;
}
