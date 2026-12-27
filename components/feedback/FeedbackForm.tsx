'use client';

import { useId, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button, Field } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { FEEDBACK_MAX_CHARS, pageOf } from '@/lib/feedback';

type Result = 'sent' | 'unavailable' | 'rate' | 'failed';
const NEAR = FEEDBACK_MAX_CHARS * 0.9; // the count shows from here

/** One box for a tester's message. The page it came from (?from=) and an error's digest (?digest=) ride along, with the
 *  language, theme and window size; the server adds the browser and the build. */
export default function FeedbackForm() {
  const t = useT();
  const fmt = useFormat();
  const countId = useId();
  const q = useSearchParams();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    const html = document.documentElement;
    try {
      const r = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text, path: pageOf(q.get('from') ?? '') || undefined, digest: q.get('digest') ?? undefined,
          locale: html.lang, theme: html.dataset.theme ?? 'system', viewport: `${window.innerWidth}x${window.innerHeight}`,
        }),
      });
      setResult(r.ok ? 'sent' : r.status === 503 ? 'unavailable' : r.status === 429 ? 'rate' : 'failed');
      if (r.ok) setText('');
    } catch {
      setResult('failed');
    }
    setBusy(false);
  }

  // a longer text is kept as typed or pasted and can't be sent until it is cut, never cut for you
  const over = text.length > FEEDBACK_MAX_CHARS;
  const near = text.length >= NEAR;
  return (
    <form onSubmit={(e) => void send(e)} className="box max-w-[40rem] space-y-4 bg-surface p-5">
      <Field label={t('feedback.label')} hint={t('feedback.hint')}>
        <textarea required rows={8} value={text} onChange={(e) => setText(e.target.value)}
          aria-invalid={over || undefined} aria-describedby={near ? countId : undefined} />
      </Field>
      {near && <p id={countId} data-testid="feedback-count" className={`font-num text-sm ${over ? 'font-bold text-ink' : 'text-ink-soft'}`}>
        {fmt.number(text.length)} / {fmt.number(FEEDBACK_MAX_CHARS)}</p>}
      <Button type="submit" variant="primary" disabled={busy || !text.trim() || over}>{t('feedback.send')}</Button>
      <p role="status" className="min-h-6 font-bold">{result && t(`feedback.${result}`)}</p>
    </form>
  );
}
