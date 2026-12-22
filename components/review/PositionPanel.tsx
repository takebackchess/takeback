'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Color } from 'chess.js';
import { useT } from '@/components/i18n/I18nProvider';
import { structures, type Structure } from '@/lib/analysis/structure';
import { BOOK_PLIES, bookNote, type BookNote } from '@/lib/openings/wikibooks';
import type { MsgKey } from '@/lib/i18n/t';

const planKey = (s: Structure) => `plan.${s.kind}.${s.who}` as MsgKey;

/**
 * The shown position's pawn structure and imbalances with their standard plans for your side, and, while the
 * moves are still in the opening book and online sources are allowed, the Wikibooks note on it.
 */
export default function PositionPanel({ fen, sans, me, online }: { fen: string; sans: string[]; me: Color; online: boolean }) {
  const t = useT();
  const list = useMemo(() => structures(fen, me), [fen, me]);
  const key = sans.join(' ');
  const [book, setBook] = useState<{ key: string; note: BookNote | null } | null>(null);
  useEffect(() => {
    const moves = key ? key.split(' ') : [];
    if (!online || !moves.length || moves.length > BOOK_PLIES) return;
    let alive = true;
    void bookNote(moves).then((note) => { if (alive) setBook({ key, note }); });
    return () => { alive = false; };
  }, [key, online]);
  const note = online && book?.key === key ? book.note : null;
  if (!list.length && !note) return null;
  return (
    <section aria-labelledby="pos-h" data-testid="position-panel" className="border-t-[1.5px] border-ink pt-3 [ol+&]:border-t-0 [ol+&]:pt-0">
      <h2 id="pos-h" className="font-medium">{t('review.pos.title')}</h2>
      {list.length > 0 && (
        <ul className="mt-2 space-y-2 text-sm">
          {list.map((s) => (
            <li key={s.kind + s.who} data-testid="structure">
              <strong>{t(`plan.${s.kind}.title` as MsgKey)}</strong>
              {(s.who === 'mine' || s.who === 'theirs') && <span className="text-ink-soft"> ({t(`plan.who.${s.who}`)})</span>}.{' '}
              {t(planKey(s), { square: s.square ?? '' })}
            </li>
          ))}
        </ul>
      )}
      {note && (
        <div data-testid="book-note" className="mt-3 text-sm">
          <p className="font-medium">{t('review.pos.book')}</p>
          <p lang="en" dir="ltr" className="mt-1 whitespace-pre-line text-ink-soft">{note.text}</p>
          <p className="mt-1 text-ink-soft">
            <a href={note.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">{t('review.pos.source')}</a>{' '}
            {t('review.pos.licence')}
          </p>
        </div>
      )}
    </section>
  );
}
