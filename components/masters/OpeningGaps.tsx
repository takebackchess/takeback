'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from '@/components/LocaleLink';
import { Chess } from 'chess.js';
import dynamic from 'next/dynamic';
import { Button, SectionHead } from '@/components/ui';
import { displayName } from '@/lib/names';
import { checkGaps, gapView, LOADING, watchGaps } from '@/lib/masters/gapRunner';
import { groupGaps } from '@/lib/masters/gaps';
import { gapRepair } from '@/lib/openings/repair';
import RepairButton from '@/components/openings/RepairButton';
import type { GapRow } from '@/lib/types';
import { useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import { San } from '@/components/chess/San';

// chessground loads only when a gap board is shown; the placeholder keeps the board's square.
const Board = dynamic(() => import('@/components/Board'), { loading: () => <div className="aspect-square w-full max-w-[480px] xl:max-w-[600px]" /> });

const half = (x: number) => `${Math.floor(x) || (x % 1 ? '' : '0')}${x % 1 ? '½' : ''}`;

/** "1. d4 Nf6 2. ?" — the moves that led to the gap, then the move to find. */
function line(sans: string[], ply: number) {
  const out: string[] = [];
  for (let i = 0; i < ply; i++) {
    const n = Math.floor(i / 2) + 1;
    const san = i === ply - 1 ? '?' : sans[i];
    out.push(i % 2 === 0 ? `${n}. ${san}` : san);
  }
  return out.join(' ');
}

function arrow(fen: string, san?: string) {
  if (!san) return undefined;
  try {
    const m = new Chess(fen).move(san);
    return [{ from: m.from, to: m.to }];
  } catch {
    return undefined;
  }
}

/** The masters' first choice at a gap as a line for your file: the opponent's move before the gap, then that move. */
function repairOf(g: GapRow, ply: number, master?: string) {
  // shortcut: a line starts with the opponent's move, so a gap at White's first move has no button (lib/openings/repair.ts)
  if (ply < 2 || !master) return undefined;
  const c = new Chess();
  try { for (const s of g.sans.slice(0, ply - 2)) c.move(s); } catch { return undefined; }
  return gapRepair(g.userColor === 'w' ? 'white' : 'black', c.fen(), g.sans[ply - 2], master);
}

const FIRST = 3; // groups shown before "Show the other …"

export default function OpeningGaps() {
  const t = useT();
  const v = useSyncExternalStore(watchGaps, gapView, () => LOADING);
  const [all, setAll] = useState(false);
  useEffect(() => { void checkGaps(); }, []); // goes on after this page is left (lib/masters/gapRunner.ts)

  const found = v.rows.flatMap((r) => (r.gap && typeof r.gap === 'object' ? [{ ...r, gap: r.gap }] : []));
  const byId = new Map(found.map((r) => [r.gameId, r]));
  const groups = groupGaps(found.map((r) => r.gap));
  const opponentFirst = v.rows.filter((r) => r.gap === 'opponent').length;
  const progress = t('masters.gaps.checked', { checked: v.rows.length, count: v.total });
  const going = v.phase === 'running' || v.phase === 'elsewhere';
  let status = '';
  if (v.paused) status = t('masters.gaps.paused');
  else if (v.phase === 'done') status = `${progress}.${opponentFirst ? ` ${t('masters.gaps.opponentFirst', { count: opponentFirst })}` : ''}`;
  else if (going) status = `${progress}…`;
  else if (v.total) status = `${progress}.`;

  let message = null;
  if (v.phase === 'loading') message = <p aria-hidden="true">&nbsp;</p>; // holds the line the next message takes
  else if (v.phase === 'nogames') message = <p><T k="masters.gaps.noGames" components={{ link: (s) => <Link className="link" href="/import">{s}</Link> }} /></p>;
  else if (v.phase === 'signin') message = <p><T k="masters.signInAgain" components={{ link: (s) => <Link className="link" href="/settings">{s}</Link> }} /></p>;
  else if (v.phase === 'missing') message = <p>{t('masters.gaps.missing')}</p>;
  else if (v.phase === 'rejected') message = <p>{t('masters.rejected')}</p>;
  else if (v.phase === 'rate') message = <p>{t('masters.rate')}</p>;
  else if (v.phase === 'error') message = <p>{t('masters.unreachable')}</p>;
  else if (v.phase === 'done' && !groups.length) message = <p>{t('masters.gaps.none')}</p>;
  else if (v.phase === 'offline') message = <p>{t('masters.gaps.offline')}</p>;
  else if (v.phase === 'elsewhere') message = <p className="text-sm text-ink-soft">{t('masters.gaps.elsewhere')}</p>;
  else if (v.phase === 'running') message = <p className="text-sm text-ink-soft">{t('masters.gaps.background')}</p>;
  const again = ['signin', 'missing', 'rejected', 'rate', 'error'].includes(v.phase);

  return (
    <section aria-labelledby="gaps-h" className="min-w-0 space-y-4">
      <div className="max-w-[40rem] space-y-1">
        <SectionHead id="gaps-h">{t('masters.gaps.title')}</SectionHead>
        <p className="text-ink-soft">{t('masters.gaps.intro')}</p>
      </div>
      <p aria-live="polite" className="text-sm font-medium tabular-nums empty:hidden">{status}</p>
      {message}
      {again && <Button onClick={() => void checkGaps()}>{t('masters.gaps.checkAgain')}</Button>}
      {groups.length > 0 && (
        <ol className="divide-y divide-rule-soft border-y-[1.5px] border-ink">
          {(all ? groups : groups.slice(0, FIRST)).map((g) => {
            const first = byId.get(g.gameIds[0])!;
            const sum = g.avgScore * g.count;
            const fix = repairOf(first, g.ply, g.masters[0]);
            return (
              <li key={g.fen.split(' ').slice(0, 4).join(' ')} className="grid gap-4 py-5 sm:grid-cols-[12rem_1fr] sm:gap-6">
                <div className="w-48 max-w-full">
                  <Board fen={g.fen} orientation={first.userColor === 'w' ? 'white' : 'black'} interactive={false} announce={false} arrows={arrow(g.fen, g.masters[0])} />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-title font-semibold tabular-nums"><San>{line(first.sans, g.ply)}</San></h3>
                  <p><T k="masters.gaps.youPlayed" vars={{ moves: g.played.join(', ') }} components={{ b: (s) => <strong className="text-danger"><San>{s}</San></strong> }} /></p>
                  <p><T k="masters.gaps.mastersPlayed" vars={{ moves: g.masters.join(', ') }} components={{ b: (s) => <strong><San>{s}</San></strong> }} /></p>
                  <p className="text-ink-soft tabular-nums">{t('masters.gaps.games', { count: g.count, score: half(sum) })}</p>
                  <ul className="flex flex-wrap gap-x-4 gap-y-1">
                    {g.gameIds.map((id) => (
                      <li key={id}><Link className="link" href={`/games/${encodeURIComponent(id)}?ply=${byId.get(id)!.gap.ply}`}>{t('masters.gaps.review', { name: displayName(v.opponents.get(id) ?? '', t) })}</Link></li>
                    ))}
                  </ul>
                  {fix && <div className="pt-1"><RepairButton r={fix} /></div>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {!all && groups.length > FIRST && <Button onClick={() => setAll(true)}>{t('masters.gaps.more', { count: groups.length - FIRST })}</Button>}
    </section>
  );
}
