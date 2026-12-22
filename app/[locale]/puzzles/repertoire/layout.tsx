import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/puzzles/repertoire', 'puzzles.rep.title', 'puzzles.rep.lead');

export default function Layout({ children }: LayoutProps<'/[locale]/puzzles/repertoire'>) {
  return children;
}
