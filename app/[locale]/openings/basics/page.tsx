import BasicsView from '@/components/openings/BasicsView';
import ResetOnHide from '@/components/ResetOnHide';
import { getLocale } from '@/lib/i18n/server';
import type { MsgKey } from '@/lib/i18n/t';
import { loadBasics } from '@/lib/openings/guides';
import { pageMetadata } from '@/lib/seo';

export async function generateMetadata() {
  const text = await loadBasics(await getLocale());
  return pageMetadata('/openings/basics', text.name as MsgKey, text.suits as MsgKey); // t() gives a text that is no key back as it is
}

export default async function BasicsPage() {
  const text = await loadBasics(await getLocale());
  return <main className="overflow-x-clip px-4 pb-16 pt-6 sm:px-6"><ResetOnHide><BasicsView text={text} /></ResetOnHide></main>;
}
