import { unlistedMetadata } from '@/lib/seo';

// The game lives in this browser's own data, which the server can't read: one title for every review, never indexed.
export const generateMetadata = () => unlistedMetadata('/games', 'games.review.title', 'games.meta');

export default function Layout({ children }: LayoutProps<'/[locale]/games/[id]'>) {
  return children;
}
