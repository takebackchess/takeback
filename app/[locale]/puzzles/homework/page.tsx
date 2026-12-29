'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from '@/components/LocaleLink';
import PuzzleBoard from '@/components/puzzle/PuzzleBoard';
import { Button, PageHeader } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { getHomework, nextAfter, nextIndex, recordHomework, recordShown, removeHomework, summary, type HomeworkSet } from '@/lib/share/sets';
import { dueDay, homeworkBranch, homeworkNotes } from '@/lib/share/homework';
import { saveResult } from '@/lib/saving';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
const LINK = 'inline-flex min-h-11 items-center link'; // 44px tall: a tap target on a phone

const MARKS = [['f', 'shared.hw.mark.f'], ['l', 'shared.hw.mark.l'], ['s', 'shared.hw.mark.s'], ['x', 'shared.hw.mark.x']] as const;

/** The finished set as a message for the coach (355): the phone's share sheet, else copied. No account, and nothing goes through our server. */
function SendResult({ set }: { set: HomeworkSet }) {
  const t = useT();
  const [state, setState] = useState<'sent' | 'byHand'>();
  const s = summary(set), marks = [...(s.marks ?? '')];
  const text = [`Takeback: ${set.title}`, t('shared.homeworkLine', { firstTry: s.firstTry, solved: s.solved, total: s.total }),
    ...MARKS.flatMap(([m, key]) => { const at = marks.flatMap((x, i) => (x === m ? [i + 1] : [])); return at.length ? [`${t(key)}: ${at.join(', ')}`] : []; })].join('\n');
  async function send() {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ text });
      await navigator.clipboard.writeText(text);
      setState('sent');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setState('byHand');
    }
  }
  return (
    <div className="space-y-2">
      <p>{t('homework.sendText')}</p>
      <Button variant="primary" data-testid="homework-send" onClick={() => void send()}>{t('homework.send')}</Button>
      <p role="status">{state === 'sent' && t('homework.sent')}</p>
      {state === 'byHand' && <label className="block text-sm">{t('homework.sendFailed')}<textarea readOnly value={text} autoFocus rows={text.split('\n').length + 1} onFocus={(e) => e.target.select()} className="mt-1 block w-full border-2 border-ink bg-surface p-3" /></label>}
    </div>
  );
}

/** Plays a homework set: each open position in turn, first tries (and shown solutions) recorded for the coach's next snapshot. */
function Play() {
  const t = useT();
  const fmt = useFormat();
  const id = useSearchParams().get('set') ?? '';
  const [set, setSet] = useState<HomeworkSet | 'unread' | null | undefined>(undefined);
  const [at, setAt] = useState<number | undefined>();
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    let alive = true;
    getHomework(id).then((s) => { if (alive) { setSet(s ?? null); setAt(s ? nextIndex(s) : undefined); } }, () => alive && setSet('unread'));
    return () => { alive = false; };
  }, [id]);

  if (set === undefined) return <main className={MAIN}>{t('home.loading')}</main>;
  if (!set || set === 'unread' || removed) return (
    <main className={MAIN}>
      <PageHeader title={t('puzzles.homework')} lead={t(removed ? 'homework.removed' : set ? 'homework.unread' : 'homework.notHere')} />
      <Link href="/puzzles" className={LINK}>{t('homework.back')}</Link>
    </main>
  );

  const s = summary(set);
  const pos = set.positions[at ?? 0];
  // the coach's tree: other lines followed, refuted tries shown with the coach's refutation, comments move by move
  const tree = {
    branch: (uci: string, played: string[]) => {
      const b = homeworkBranch(pos, played, uci);
      return b && 'refuted' in b ? { refuted: b.refuted, say: t('homework.refuted', { line: b.san }) } : b;
    },
    note: (played: string[], n: number) => {
      const notes = homeworkNotes(pos, played, n);
      return notes.length > 0 && <p data-testid="homework-move-note"><span className="font-medium">{t('homework.note')}</span> <bdi>{notes.join(' ')}</bdi></p>;
    },
  };
  const record = async (f: (id: string, at: number) => Promise<void>) => {
    if (at === undefined) return;
    try {
      await saveResult(f(set.id, at));
      const fresh = await getHomework(set.id);
      if (fresh) setSet(fresh);
    } catch { /* <SaveFailed> says it */ }
  };
  const onDone = (r: { solved: boolean }) => record((id, k) => recordHomework(id, k, r.solved));
  const onLater = () => void record((id, k) => recordHomework(id, k, true)); // the first try stays the first try (356)
  // the next open position after this one, round the set; none but this one: done (Next always moves on, so the
  // "next puzzle after three wrong tries" setting can't leave you on the same board)
  const next = () => setAt(nextAfter(set, at!));
  const due = set.due && t('puzzles.homeworkDue', { date: fmt.day(dueDay(set.due)) });
  return (
    <main className={MAIN}>
      <DrillHeader title={<bdi>{set.title}</bdi>} lead={<>{due && <span className="block" data-testid="homework-due">{due}</span>}{t('shared.homeworkLine', { firstTry: s.firstTry, solved: s.solved, total: s.total })}</>}
        actions={<Button variant="quiet" className="text-danger" onClick={() => {
          if (window.confirm(t('homework.removeConfirm', { title: set.title }))) void removeHomework(set.id).then(() => setRemoved(true), () => {});
        }}>{t('homework.remove')}</Button>} />
      {at === undefined ? (
        <div className="max-w-[40rem] space-y-3">
          <p role="status" data-testid="homework-done" className="text-title font-semibold">{t('homework.done', { firstTry: s.firstTry, total: s.total })}</p>
          <SendResult set={set} />
          <Link href="/puzzles" className={LINK}>{t('homework.back')}</Link>
        </div>
      ) : (
          <PuzzleBoard lead={<p className="text-ink-soft tabular-nums">{t('homework.position', { n: at + 1, total: s.total })}</p>} key={`${set.id}:${at}`} id={`homework:${set.id}:${at}`} start={pos} onDone={(r) => void onDone(r)} onLater={onLater} onNext={next} onShown={(passed) => { if (!passed) void record(recordShown); }}
            tree={tree} alsoText={(best) => t('homework.also', { best })}
            review={pos.comment && <p data-testid="homework-comment"><span className="font-medium">{t('homework.note')}</span> <bdi>{pos.comment}</bdi></p>} />
      )}
    </main>
  );
}

export default function HomeworkPage() {
  return <Suspense fallback={<main className={MAIN}>{useT()('home.loading')}</main>}><Play /></Suspense>;
}
