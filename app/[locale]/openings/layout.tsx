import { Messages } from '@/components/i18n/Messages';

// This segment's client messages on top of the layout's (lib/i18n/route-keys.json).
export default function Layout({ children }: LayoutProps<'/[locale]/openings'>) {
  return <Messages route="openings">{children}</Messages>;
}
