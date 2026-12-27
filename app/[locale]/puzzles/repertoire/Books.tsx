'use client';

import { readPgnFile } from '@/lib/pgn/parse';
import { useState, type FormEvent } from 'react';
import { Button, buttonClass, Field, SectionHead } from '@/components/ui';
import { useT } from '@/components/i18n/I18nProvider';
import { BookTooBig, deleteBook, DEPTHS, MAX_BOOK_CHARS, MAX_RAW_CHARS, replaceBook, saveBook, setBookDepth, type loadRepertoire } from '@/lib/openings/repertoire';
import { PgnMoveError } from '@/lib/pgn/tree';
import type { MsgKey } from '@/lib/i18n/t';
import type { Side } from '@/lib/prep';
import { errorLine } from '@/lib/saving';

type Books = Awaited<ReturnType<typeof loadRepertoire>>['books'];
const ERRORS: Record<string, MsgKey> = { total: 'puzzles.rep.book.total', empty: 'puzzles.rep.book.empty' };
const kb = (chars: number) => Math.ceil(chars / 1000);

/** Imported repertoires, apart from the one read from your games: the list (with delete) and the import form. `side` is
 *  the colour the page shows: the form's default; an import names its colour so the page can show it. */
export default function Books({ books, side, onChange }: { books: Books; side?: Side; onChange: (imported?: Side) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const failed = (err: unknown) => {
    const m = (err as Error).message;
    setError(err instanceof PgnMoveError ? t('puzzles.rep.book.bad', { san: err.san })
      : err instanceof BookTooBig ? t('puzzles.rep.book.size', { size: kb(err.size), max: kb(MAX_BOOK_CHARS) })
      : m === 'raw' ? t('puzzles.rep.book.raw', { max: kb(MAX_RAW_CHARS) / 1000 })
      : ERRORS[m] ? t(ERRORS[m]) : t('puzzles.rep.book.failed', { error: m }));
  };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const file = f.get('file');
    const name = String(f.get('name') ?? '').trim();
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (file instanceof File && file.size > 4 * MAX_RAW_CHARS) throw new Error('raw'); // too long in any encoding
      const pgn = file instanceof File && file.size > 0 ? await readPgnFile(file) : String(f.get('pgn') ?? '');
      const color = f.get('color') === 'black' ? 'black' : 'white';
      await saveBook({ name, color, pgn });
      form.reset();
      setStatus(t('puzzles.rep.book.done', { name }));
      onChange(color);
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  }

  // W22: a new version of the file in place of the old one, its cards kept where its moves still are
  async function replace(b: Books[number], file: File | undefined, input: HTMLInputElement) {
    if (!file) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (file.size > 4 * MAX_RAW_CHARS) throw new Error('raw');
      const gone = await replaceBook(b.id, await readPgnFile(file));
      setStatus(t('puzzles.rep.book.replaced', { name: b.name, count: gone }));
      onChange();
    } catch (err) {
      failed(err);
    } finally {
      input.value = '';
      setBusy(false);
    }
  }
  const depth = (b: Books[number], v: string) => void setBookDepth(b.id, Number(v) || undefined).then(() => onChange(), failed);

  const remove = (b: Books[number]) => {
    if (window.confirm(t('puzzles.rep.book.confirmDelete', { name: b.name }))) void deleteBook(b.id).then(() => onChange(), (e) => setError(t('puzzles.rep.book.failed', { error: errorLine(e) })));
  };

  return (
    <section aria-labelledby="books-h" className="mt-6">
      <SectionHead id="books-h">{t('puzzles.rep.book.title')}</SectionHead>
      <p className="mt-2 max-w-[40rem] text-ink-soft">{t('puzzles.rep.book.lead')}</p>
      {books.length > 0 && (
        <ul role="list" className="mt-4 divide-y divide-rule border-y border-rule">
          {books.map((b) => (
            <li key={b.id} data-testid="rep-book" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
              <p className="min-w-0 break-words">
                <span className="font-semibold">{b.name}</span>{' '}
                <span className="text-ink-soft">{t(b.color === 'white' ? 'puzzles.rep.asWhite' : 'puzzles.rep.asBlack')}</span>{' '}
                <span data-testid="rep-book-count" className="text-sm tabular-nums">{t('puzzles.rep.book.moves', { count: b.moves })} {t('puzzles.rep.book.lines', { count: b.branches })}</span>
              </p>
              <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <label className="flex items-center gap-2 text-sm">
                  {t('puzzles.rep.book.depth')}
                  <select data-testid="rep-book-depth" value={b.depth ?? ''} onChange={(e) => depth(b, e.target.value)} className="!w-auto min-h-11" aria-label={t('puzzles.rep.book.depthNamed', { name: b.name })}>
                    <option value="">{t('puzzles.rep.book.depthAll')}</option>
                    {DEPTHS.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                {/* a button-styled label over a visually hidden file input, as the backup's restore (BackupPanel) */}
                <label className={buttonClass('secondary', 'cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink')}>
                  {t('puzzles.rep.book.replace')}
                  <input type="file" accept=".pgn,application/x-chess-pgn,text/plain" disabled={busy} className="sr-only" aria-label={t('puzzles.rep.book.replaceNamed', { name: b.name })}
                    onChange={(e) => void replace(b, e.target.files?.[0], e.target)} />
                </label>
                <Button variant="quiet" className="text-danger" onClick={() => remove(b)} aria-label={t('puzzles.rep.book.deleteNamed', { name: b.name })}>{t('puzzles.rep.book.delete')}</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} aria-labelledby="book-import-h" className="mt-8 grid gap-x-12 gap-y-4 md:grid-cols-2">
        <h3 id="book-import-h" className="font-semibold md:col-span-2">{t('puzzles.rep.book.importH')}</h3>
        <Field label={t('puzzles.rep.book.pgn')} hint={t('puzzles.rep.book.pgnHint')}>
          <textarea name="pgn" rows={8} dir="ltr" spellCheck={false} autoCapitalize="off" autoComplete="off" className="font-mono text-sm" />
        </Field>
        <div className="min-w-0 space-y-4">
          <Field label={t('puzzles.rep.book.file')}><input name="file" type="file" accept=".pgn,application/x-chess-pgn,text/plain" /></Field>
          <Field label={t('puzzles.rep.book.name')} hint={t('puzzles.rep.book.nameHint')}><input name="name" required maxLength={80} autoComplete="off" /></Field>
          <Field label={t('puzzles.rep.book.color')} hint={t('puzzles.rep.book.colorHint')}>
            <select name="color" defaultValue={side}>
              <option value="white">{t('games.color.white')}</option><option value="black">{t('games.color.black')}</option>
            </select>
          </Field>
          <Button type="submit" variant="primary" disabled={busy}>{t('puzzles.rep.book.submit')}</Button>
          <p role="status" data-testid="rep-book-status" className="min-h-6 font-medium">{status}</p>
          {error && <p role="alert" className="font-medium text-danger">{error}</p>}
        </div>
      </form>
    </section>
  );
}
