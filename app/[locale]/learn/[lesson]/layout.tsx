import { isLesson, LESSONS } from '@/lib/lessons/lesson';
import { notFoundMetadata, pageMetadata } from '@/lib/seo';
import type { MsgKey } from '@/lib/i18n/t';

// Prerender the lessons so their cached HTML boots offline without a follow-up RSC fetch; the page turns any other
// address away.
export const generateStaticParams = () => LESSONS.map((lesson) => ({ lesson }));

// The page is a client component, so its <title> and description come from here: the lesson's own title.
export async function generateMetadata({ params }: LayoutProps<'/[locale]/learn/[lesson]'>) {
  const { lesson } = await params;
  return isLesson(lesson)
    ? pageMetadata(`/learn/${lesson}`, `learn.lesson.${lesson}.title` as MsgKey, 'learn.lessons.lead')
    : notFoundMetadata(); // the page turns it away
}

export default function Layout({ children }: LayoutProps<'/[locale]/learn/[lesson]'>) {
  return children;
}
