import { notFound } from 'next/navigation';
import Lesson from '@/components/learn/Lesson';
import { isLesson } from '@/lib/lessons/lesson';

// The lessons are prerendered (the layout's generateStaticParams), so params are read here with no <Suspense>: any
// other address is rendered on request and is a real 404, before a byte of the page is sent.
export default async function Page({ params }: PageProps<'/[locale]/learn/[lesson]'>) {
  const { lesson } = await params;
  if (!isLesson(lesson)) notFound();
  // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
  return <main className="overflow-x-clip px-4 pb-16 pt-10 sm:px-6 sm:pt-14"><Lesson key={lesson} id={lesson} /></main>;
}
