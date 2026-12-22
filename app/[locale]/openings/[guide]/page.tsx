import { notFound } from 'next/navigation';
import GuideView from '@/components/openings/GuideView';
import { getLocale } from '@/lib/i18n/server';
import { guide, loadGuide } from '@/lib/openings/guides';

export default async function GuidePage({ params }: PageProps<'/[locale]/openings/[guide]'>) {
  const g = guide((await params).guide);
  if (!g) notFound();
  const text = await loadGuide(await getLocale(), g.id);
  // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
  return <main className="overflow-x-clip px-4 pb-16 pt-6 sm:px-6"><GuideView key={g.id} id={g.id} text={text} /></main>;
}
