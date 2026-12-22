import { notFound } from 'next/navigation';
import GameLesson from '@/components/masters/GameLesson';
import { isGameLesson } from '@/lib/masters/lessons';

export default async function Page({ params }: PageProps<'/[locale]/masters/lessons/[id]'>) {
  const { id } = await params;
  if (!isGameLesson(id)) notFound();
  // little space on top: the board and the words share one screen on a laptop. overflow-x-clip: see learn/[lesson]
  return <main className="overflow-x-clip px-4 pb-16 pt-4 sm:px-6 sm:pt-6"><GameLesson key={id} id={id} /></main>;
}
