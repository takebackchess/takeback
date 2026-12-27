'use client';

import { useEffect, useState } from 'react';
import Link from '@/components/LocaleLink';
import { explorer, RateLimited, SignInExpired, TokenMissing, TokenRejected } from '@/lib/masters/explorer';
import type { ExplorerResult } from '@/lib/types';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import { figurines } from '@/components/chess/San';
import { ROW, ROW_FIGURE, ROW_LINK, Sheet } from '@/components/ui/Sheet';

const LOOKUP_DELAY_MS = 400;

type State = { fen: string; kind: 'data'; data: ExplorerResult } | { fen: string; kind: 'signin' | 'missing' | 'rejected' | 'rate' | 'error' };

/** Masters' moves in `fen`, looked up on demand; `played` is the move the game went on with. Not `online` (the "Use
 *  online sources" switch): nothing is asked and nothing shown. */
export default function ExplorerPanel({ fen, played, online }: { fen: string; played?: string; online: boolean }) {
  const t = useT();
  const f = useFormat();
  const pct = (n: number, of: number) => f.percent(of ? n / of : 0);
  const [state, setState] = useState<State>();

  useEffect(() => {
    if (!online) return;
    let alive = true; // a response for an earlier ply is dropped
    const show = (data: ExplorerResult) => alive && setState({ fen, kind: 'data', data });
    // Stepping through plies must not queue a network lookup per ply: only a ply the user stays on is fetched.
    const t = setTimeout(() => {
      explorer.lookup(fen).then(show, (e) => alive && setState({
        fen,
        kind: e instanceof SignInExpired ? 'signin' : e instanceof TokenMissing ? 'missing' : e instanceof TokenRejected ? 'rejected' : e instanceof RateLimited ? 'rate' : 'error',
      }));
    }, LOOKUP_DELAY_MS);
    explorer.cached(fen).then((d) => { if (d) { clearTimeout(t); show(d); } }, () => {});
    return () => { alive = false; clearTimeout(t); };
  }, [fen, online]);

  if (!online) return null;
  const s = state?.fen === fen ? state : undefined;
  let body;
  if (!s) body = <p className="text-ink-soft">{t('masters.explorer.loading')}</p>;
  else if (s.kind === 'signin') body = <p><T k="masters.signInAgain" components={{ link: (s) => <Link className="link" href="/settings">{s}</Link> }} /></p>;
  else if (s.kind === 'missing') body = <p>{t('masters.explorer.missing')}</p>;
  else if (s.kind === 'rejected') body = <p>{t('masters.rejected')} <Link className="link" href="/masters">{t('masters.explorer.openToken')}</Link></p>;
  else if (s.kind === 'rate') body = <p>{t('masters.rate')}</p>;
  else if (s.kind !== 'data') body = <p>{t('masters.unreachable')}</p>;
  else if (s.data.total < 5) body = <p>{t('masters.explorer.left')}</p>;
  else {
    const { moves, topGames, total } = s.data;
    body = (
      <>
        <p className="text-sm text-ink-soft tabular-nums">{t('masters.explorer.reached', { count: total, n: f.number(total) })}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-start tabular-nums">
            <thead className="text-sm text-ink-soft">
              <tr className="border-b border-rule">
                <th scope="col" className="text-start py-1 pe-3 font-normal">{t('masters.explorer.move')}</th>
                <th scope="col" className="py-1 pe-3 text-end font-normal max-sm:pe-1.5">{t('masters.explorer.games')}</th>
                <th scope="col" className="py-1 pe-3 text-end font-normal max-sm:pe-1.5">{t('masters.explorer.white')}</th>
                <th scope="col" className="py-1 pe-3 text-end font-normal max-sm:pe-1.5">{t('masters.explorer.draw')}</th>
                <th scope="col" className="py-1 text-end font-normal">{t('masters.explorer.black')}</th>
              </tr>
            </thead>
            <tbody>
              {moves.map((m) => {
                const mine = m.san === played;
                return (
                  <tr key={m.uci} aria-current={mine ? 'true' : undefined} className={`border-b border-rule-soft last:border-0 ${mine ? 'bg-surface-2 font-bold' : ''}`}>
                    <th scope="row" className="text-start py-1.5 ps-2 pe-3 font-bold">{figurines(m.san)}{mine && <span className="font-normal text-ink-soft"> {t('masters.explorer.played')}</span>}</th>
                    <td className={`py-1.5 pe-3 text-end max-sm:pe-1.5 ${ROW_FIGURE}`}>{f.number(m.games)}</td>
                    <td className={`py-1.5 pe-3 text-end max-sm:pe-1.5 ${ROW_FIGURE}`}>{pct(m.white, m.games)}</td>
                    <td className={`py-1.5 pe-3 text-end max-sm:pe-1.5 ${ROW_FIGURE}`}>{pct(m.draws, m.games)}</td>
                    <td className={`py-1.5 text-end ${ROW_FIGURE}`}>{pct(m.black, m.games)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {played && !moves.some((m) => m.san === played) && <p>{figurines(t('masters.explorer.wentOn', { move: played }))}</p>}
        {topGames.length > 0 && (
          <>
            <h3 id="model-games-h" className="font-bold">{t('masters.explorer.modelGames')}</h3>
            {/* rows, each one link stretched over its row: a 44px target on a phone */}
            <Sheet aria-labelledby="model-games-h">
              <tbody>
                {topGames.slice(0, 4).map((g) => (
                  <tr key={g.id} className={ROW}>
                    <td><a className={ROW_LINK} href={`https://lichess.org/${g.id}`} target="_blank" rel="noreferrer">{g.white}–{g.black}, {g.year}</a></td>
                    <td className={`text-end text-ink-soft ${ROW_FIGURE}`}>{g.winner === 'white' ? '1–0' : g.winner === 'black' ? '0–1' : '½–½'}</td>
                  </tr>
                ))}
              </tbody>
            </Sheet>
          </>
        )}
      </>
    );
  }

  return (
    <section aria-labelledby="masters-h" data-testid="explorer-panel" className="space-y-2 border-t-[1.5px] border-ink pt-3 text-sm [ol+&]:border-t-0 [ol+&]:pt-0">
      <h2 id="masters-h" className="text-base font-medium">{t('masters.explorer.title')}</h2>
      {body}
    </section>
  );
}
