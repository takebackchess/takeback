import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import SentComic from '@/components/comic/SentComic';
import { decodeComic } from '@/lib/comic/code';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const t = await getT(), title = t('comic.meta.title'), description = t('comic.meta.description');
  return { title: { absolute: `${title} — Takeback` }, description, openGraph: { title, description }, twitter: { card: 'summary_large_image', title, description }, robots: { index: false, follow: false } };
}

async function Sent({ params }: { params: Promise<{ code: string }> }) {
  const comic = decodeComic((await params).code);
  if (!comic) notFound();
  return <SentComic comic={comic} />;
}

export default function Page({ params }: PageProps<'/[locale]/comic/[code]'>) {
  return <main><Suspense fallback={<div className="min-h-svh" />}><Sent params={params} /></Suspense></main>;
}
