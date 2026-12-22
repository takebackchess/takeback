import { notFound } from 'next/navigation';
import { notFoundMetadata } from '@/lib/seo';

// the stages with a page of their own, and the addresses of the first three levels before the course
const LEVELS = ['board', 'lines', 'knight', 'pieces', 'moves', 'mate', 'puzzles', '1', '2', '3'];

// The stages are prerendered, so params are read here with no <Suspense>: any other value is rendered on request and shows the
// not-found page (noindex).
// shortcut: the first request for an unknown value answers 200 with that page (the prerendered shell is sent before
// notFound() runs; dynamicParams=false isn't available with cacheComponents); later ones are 404. Upgrade by
// rejecting unknown values in proxy.ts if a real first-hit 404 ever matters.
export const generateStaticParams = () => LEVELS.map((level) => ({ level }));

// A stage keeps the blindfold layout's title.
export async function generateMetadata({ params }: LayoutProps<'/[locale]/blindfold/[level]'>) {
  return LEVELS.includes((await params).level) ? {} : notFoundMetadata();
}

export default async function Layout({ children, params }: LayoutProps<'/[locale]/blindfold/[level]'>) {
  if (!LEVELS.includes((await params).level)) notFound();
  return children;
}
