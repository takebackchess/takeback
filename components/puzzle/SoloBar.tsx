'use client';

import { useEffect } from 'react';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { useRouter } from 'next/navigation';
import { localeHref } from '@/lib/i18n/config';
import { keyIs } from '@/lib/keys';
import { LiveBoard, setSolo, soloOn } from '@/lib/solo';

/** The two things left above a board that is being solved: the way out, and the rest of the page. Seen only while the
 *  page is cleared (globals.css, [data-solo]). Stands over the loading board too, so nothing jumps.
 *  onStop: what Stop does; without it, back to the page the person came from.
 *  ownToggle: the board below (PuzzleBoard) has its own "Only the board" and Z; everywhere else they are here. */
export default function SoloBar({ onStop, ownToggle }: { onStop?: () => void; ownToggle?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const leave = () => {
    const nav = (window as { navigation?: { canGoBack: boolean } }).navigation; // only pages of this site count; without it, the list of puzzles
    if (nav?.canGoBack) router.back(); else router.push(localeHref(locale, '/puzzles'));
  };
  useEffect(() => {
    if (ownToggle) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !keyIs(e, 'z')) return;
      if (e.target instanceof HTMLElement && e.target.matches('input, textarea, select, [contenteditable]')) return;
      setSolo(!soloOn());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ownToggle]);
  return (
    <>
      <LiveBoard />
      {!ownToggle && <div className="solo-off flex justify-end">
        <button type="button" data-testid="focus-toggle" title={t('puzzles.board.focusHint')} onClick={() => setSolo(true)}
          className="min-h-11 min-w-11 text-sm text-muted underline underline-offset-4 hover:text-ink">{t('puzzles.board.focus')}</button>
      </div>}
      <div className="c-solo-bar">
        <button type="button" data-stop="" data-testid="solo-stop" onClick={onStop ?? leave}>{t('puzzles.board.stop')}</button>
        <button type="button" data-testid="solo-all" onClick={() => setSolo(false)}>{t('puzzles.board.showAll')}</button>
      </div>
    </>
  );
}
