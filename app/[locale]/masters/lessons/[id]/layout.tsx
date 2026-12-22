import { GAME_LESSONS, isGameLesson } from '@/lib/masters/lessons';
import { notFoundMetadata, pageMetadata } from '@/lib/seo';

// Prerendered, as the lessons under /learn are, so their HTML boots offline; the page turns any other address away.
export const generateStaticParams = () => GAME_LESSONS.map((id) => ({ id }));

export async function generateMetadata({ params }: LayoutProps<'/[locale]/masters/lessons/[id]'>) {
  const { id } = await params;
  return isGameLesson(id) ? pageMetadata(`/masters/lessons/${id}`, `masters.lesson.${id}.title`, `masters.lesson.${id}.teaches`) : notFoundMetadata();
}

export default function Layout({ children }: LayoutProps<'/[locale]/masters/lessons/[id]'>) {
  return children;
}
