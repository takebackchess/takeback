import { decodeComic } from '@/lib/comic/code';
import { picture } from '@/lib/comic/picture';
import { STORIES } from '@/lib/home/story';
import { isLocale } from '@/lib/i18n/config';

export const alt = 'Takeback';
export { size } from '@/lib/comic/picture';
export const contentType = 'image/png';

export default async function Image({ params }: { params: Promise<{ locale: string; code: string }> }) {
  const { locale, code } = await params;
  return picture(decodeComic(code) ?? STORIES[0], isLocale(locale) ? locale : 'en'); // a broken address: the home page's picture
}
