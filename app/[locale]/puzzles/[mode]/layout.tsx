import { notFound } from 'next/navigation';
import { notFoundMetadata, unlistedMetadata } from '@/lib/seo';
import type { MsgKey } from '@/lib/i18n/t';

// Each mode's title, as the page's h1 says it; the keys are MODES in page.tsx.
const TITLES: Record<string, MsgKey> = {
  targeted: 'puzzles.modeTitle.targeted', rated: 'puzzles.modeTitle.rated', theme: 'puzzles.modeTitle.theme',
  mistakes: 'puzzles.mistakes', critical: 'puzzles.critical.title',
};
const MODES = Object.keys(TITLES);

// Prerender the known modes so their cached HTML boots offline without a follow-up RSC fetch. Params are then read
// here with no <Suspense>: any other value is rendered on request and shows the
// not-found page (noindex).
// shortcut: the first request for an unknown value answers 200 with that page (the prerendered shell is sent before
// notFound() runs; dynamicParams=false isn't available with cacheComponents); later ones are 404. Upgrade by
// rejecting unknown values in proxy.ts if a real first-hit 404 ever matters.
export const generateStaticParams = () => MODES.map((mode) => ({ mode }));

// One page per mode, each with its own title; the modes are steps of the puzzles page, not pages to index.
export async function generateMetadata({ params }: LayoutProps<'/[locale]/puzzles/[mode]'>) {
  const { mode } = await params;
  return MODES.includes(mode) ? unlistedMetadata('/puzzles', TITLES[mode], 'puzzles.meta') : notFoundMetadata();
}

export default async function ModeLayout({ children, params }: LayoutProps<'/[locale]/puzzles/[mode]'>) {
  if (!MODES.includes((await params).mode)) notFound();
  return children;
}
