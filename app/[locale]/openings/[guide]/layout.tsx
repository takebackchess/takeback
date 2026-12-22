import { getLocale } from '@/lib/i18n/server';
import type { MsgKey } from '@/lib/i18n/t';
import { guide, GUIDES, loadGuide } from '@/lib/openings/guides';
import { notFoundMetadata, pageMetadata } from '@/lib/seo';

// Prerendered, like the lessons, so a guide opens offline once it was seen; the page turns any other address away.
export const generateStaticParams = () => GUIDES.map((g) => ({ guide: g.id }));

export async function generateMetadata({ params }: LayoutProps<'/[locale]/openings/[guide]'>) {
  const g = guide((await params).guide);
  if (!g) return notFoundMetadata();
  const text = await loadGuide(await getLocale(), g.id);
  return pageMetadata(`/openings/${g.id}`, text.name as MsgKey, text.suits as MsgKey); // t() gives a text that is no key back as it is
}

export default function Layout({ children }: LayoutProps<'/[locale]/openings/[guide]'>) {
  return children;
}
