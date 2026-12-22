import type { ReactNode } from 'react';
import { getLocale, routeMessages, type Route } from '@/lib/i18n/server';
import { I18nProvider } from './I18nProvider';

// A segment's client messages on top of the layout's, so a page ships the keys it uses rather than the whole catalog.
export async function Messages({ route, children }: { route: Route; children: ReactNode }) {
  const locale = await getLocale();
  return <I18nProvider locale={locale} messages={routeMessages(locale, route)}>{children}</I18nProvider>;
}
