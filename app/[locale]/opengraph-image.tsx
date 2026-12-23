import { picture } from '@/lib/comic/picture';
import { STORIES } from '@/lib/home/story';
import { isLocale } from '@/lib/i18n/config';

export const alt = 'Takeback';
export { size } from '@/lib/comic/picture';
export const contentType = 'image/png';

export default async function Image({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return picture(STORIES[0], isLocale(locale) ? locale : 'en');
}
