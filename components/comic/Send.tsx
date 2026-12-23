'use client';

import { useState } from 'react';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { Button } from '@/components/ui';
import { encodeComic, type Comic } from '@/lib/comic/code';
import { DEFAULT_LOCALE } from '@/lib/i18n/config';

/** Sends a comic: the phone's own share sheet, else the link is copied. The link holds the position and nothing else. */
export default function Send({ comic, variant = 'quiet' }: { comic: Comic; variant?: 'quiet' | 'secondary' }) {
  const t = useT();
  const locale = useLocale();
  const [state, setState] = useState<'sent' | { url: string }>();
  async function send() {
    const url = `${location.origin}${locale === DEFAULT_LOCALE ? '' : `/${locale}`}/comic/${encodeComic(comic)}`;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ url, title: t('comic.meta.title') });
      await navigator.clipboard.writeText(url);
      setState('sent');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setState({ url }); // no clipboard here: the link itself, to copy by hand
    }
  }
  return (
    <>
      <Button variant={variant} data-testid="comic-send" onClick={() => void send()}>{t(state === 'sent' ? 'comic.sent' : 'comic.send')}</Button>
      <span role="status" className="sr-only">{state === 'sent' && t('comic.sent')}</span>
      {typeof state === 'object' && <label className="block basis-full text-sm">{t('comic.sendFailed')}<input readOnly value={state.url} autoFocus onFocus={(e) => e.target.select()} className="mt-1 block min-h-11 w-full border-2 border-ink bg-surface px-3" /></label>}
    </>
  );
}
