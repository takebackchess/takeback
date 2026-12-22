import { Messages } from "@/components/i18n/Messages";

// This segment's client messages on top of the layout's (lib/i18n/route-keys.json).
export default function Layout({ children }: LayoutProps<'/[locale]/settings'>) {
  return <Messages route="settings">{children}</Messages>;
}
