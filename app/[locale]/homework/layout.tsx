import { privateMetadata } from '@/lib/share/meta';
import { Messages } from '@/components/i18n/Messages';

// Also reaches /homework/[id], the student's page.
export const generateMetadata = () => privateMetadata('homework.title');

export default function Layout({ children }: LayoutProps<'/[locale]/homework'>) {
  return <Messages route="homework">{children}</Messages>;
}
