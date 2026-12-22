import { privateMetadata } from '@/lib/share/meta';

export const generateMetadata = () => privateMetadata('shared.title');

export default function Layout({ children }: LayoutProps<'/[locale]/shared/[id]'>) {
  return children;
}
