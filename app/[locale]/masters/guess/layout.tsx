import { pageMetadata } from '@/lib/seo';

// The page is a client component, so its <title> and description come from here.
export const generateMetadata = () => pageMetadata('/masters/guess', 'masters.guess.title', 'masters.guess.card');

export default function Layout({ children }: LayoutProps<'/[locale]/masters/guess'>) {
  return children;
}
