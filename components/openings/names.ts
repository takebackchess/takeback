import { useEffect, useState } from 'react';
import { useLocale } from '@/components/i18n/I18nProvider';
import { loadNames, openingLabel, type OpeningNames } from '@/lib/openings/names';

/** Opening names as the games have them, in the reader's language; `others`: the list they stand in (openingLabel). */
export function useOpeningNames(): (opening: string, others?: readonly string[]) => string {
  const locale = useLocale();
  const [names, setNames] = useState<OpeningNames>({});
  useEffect(() => {
    let live = true;
    loadNames(locale).then((n) => live && setNames(n), () => {}); // offline: the names as the games have them
    return () => { live = false; };
  }, [locale]);
  return (opening, others) => openingLabel(opening, names, others);
}
