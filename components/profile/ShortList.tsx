'use client';

import { useState, type MouseEvent } from 'react';
import type { MsgKey } from '@/lib/i18n/t';
import { LESSON_ART } from '@/lib/comic/lessons';
import type { Scene } from '@/lib/comic/scene';
import { ART as SCENES } from '@/lib/plan/pictures';
import { trainHref } from '@/lib/puzzles/targets';
import type { ShortRow, ShortTag } from '@/lib/shortList';
import { verbOf } from '@/lib/spots';
import { useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import { PanelArt } from '@/components/comic/Panel';
import { Otto } from '@/components/mascot/Otto';
import { Board, useNow, type PatternRow } from '@/components/profile/PatternSheet';
import { ButtonLink } from '@/components/ui';

const often = (n: number) => (n >= 9 ? 9 : n >= 7 ? 7 : n) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 9;

/** "Half the time, you miss the fork." */
export const shortTitle = ({ tag, n }: ShortRow, t: ReturnType<typeof useT>) =>
  t('profile.short.title', { often: t(`profile.short.often.${often(n)}`), what: t(`profile.short.what.${tag}`) });

/** The drawing of a mistake: its lesson's, or a simpler one that reads at this size. */
const ART: Partial<Record<ShortTag, Scene>> = {
  missed_fork: { fen: '2r1k3/8/3N4/8/8/8/5PPP/6K1 b - - 0 1', me: 'w', on: 'd6', tone: 'sky', span: 5, tilt: -4, aims: [['d6', 'e8'], ['d6', 'c8']] },
  hung_piece: { fen: '4k3/8/8/2b5/5N2/8/5PPP/6K1 w - - 0 1', me: 'w', on: 'f4', tone: 'red', span: 3.6, tilt: 3 },
  conversion: { fen: '6k1/5ppp/8/8/8/8/1Q3PPP/6K1 w - - 0 1', me: 'w', on: 'b2', tone: 'sun', span: 3.6, tilt: -3 },
  missed_capture: { fen: '4k3/8/8/3r4/8/8/3R1PPP/6K1 w - - 0 1', me: 'w', on: 'd5', tone: 'sky', span: 4.4, tilt: 3, aims: [['d2', 'd5']] },
  back_rank: { fen: '6k1/8/8/8/8/8/5PPP/4r1K1 w - - 0 1', me: 'w', on: 'g1', tone: 'red', span: 4, tilt: -3, aims: [['e1', 'g1']] },
  time_trouble: { fen: '6k1/5ppp/8/8/8/2n5/5PPP/3Q2K1 w - - 0 1', me: 'w', on: 'd1', tone: 'red', span: 4, tilt: 3, aims: [['c3', 'd1']] },
  opening_error: SCENES.opening,
};
const art = (tag: ShortTag): Scene => ART[tag] ?? LESSON_ART[tag as keyof typeof LESSON_ART];

/** Ten squares, the first `n` of them crossed out. */
const TenSquares = ({ n }: { n: number }) => (
  <svg viewBox="0 0 200 20" aria-hidden="true" className="short-strip">
    {Array.from({ length: 10 }, (_, i) => (
      <g key={i}>
        <rect x={i * 20} width="20" height="20" className={i < n ? 'short-bad' : i % 2 ? 'short-dark' : 'short-light'} />
        {i < n && <path d={`M${i * 20 + 4.5} 4.5l11 11m0-11l-11 11`} />}
      </g>
    ))}
  </svg>
);

/** What goes wrong most often: up to five lines, one of them open, with one button. */
export default function ShortList({ rows }: { rows: (ShortRow & { row: PatternRow })[] }) {
  const t = useT();
  const now = useNow();
  const [shown, setShown] = useState<ShortTag>();
  // beside the list there is always one open: on a wide screen a click on the open line does not close it
  const keep = (e: MouseEvent<HTMLElement>) => { if (e.currentTarget.parentElement?.hasAttribute('open') && matchMedia('(min-width:64rem)').matches) e.preventDefault(); };
  return (
    <section aria-labelledby="short-h" data-testid="short-list" className="short-list">
      <h2 id="short-h" className="short-h">{t('profile.short.h')}</h2>
      <p className="short-sub">{t('profile.short.sub')}</p>
      {rows.map((r, i) => {
        const { tag, n, rate } = r, href = trainHref(tag), v = verbOf(tag);
        return (
          <details key={tag} name="short-mistake" open={i === 0} className="short-item" data-tag={tag}>
            <summary className="short-line" onClick={keep}>
              <span className="short-name">{t(`profile.short.name.${tag}`)}</span>
              <svg viewBox="0 0 20 20" aria-hidden="true" className="short-chev"><path d="M4 7l6 6 6-6" /></svg>
              <TenSquares n={n} />
              <span className="short-often">{n ? t('profile.short.of', { n }) : t('profile.short.of0')}</span>
            </summary>
            <div className="short-open">
              <div className="c-panel"><PanelArt p={art(tag)} /></div>
              <div className="short-tell">
                <p>{t(`profile.short.mean.${tag}`)}</p>
                <p className="short-count">{t(`profile.short.count.${tag === 'conversion' ? tag : v}` as MsgKey, { missed: rate.missed, total: rate.available })}</p>
              </div>
              {href && (
                <div className="short-do">
                  <Otto pose="point" className="short-otto" />
                  <ButtonLink href={href} variant="primary" className="short-go">{t(`profile.short.go.${tag}`)}</ButtonLink>
                </div>
              )}
              <div className="short-better">
                <p><b>{t('profile.short.better')}</b> {now(r.row)}</p>
                {r.row.games.length > 0 && (
                  <button type="button" aria-expanded={shown === tag} aria-controls={`games-${tag}`} onClick={() => setShown(shown === tag ? undefined : tag)}>{t(shown === tag ? 'profile.short.hide' : 'profile.short.games')}</button>
                )}
              </div>
              {shown === tag && <div id={`games-${tag}`} className="short-games"><Board games={r.row.games} /></div>}
            </div>
          </details>
        );
      })}
      {!rows.length && (
        <div className="short-none">
          <p>{t('profile.spots.none')}</p>
          <ButtonLink href="/import">{t('home.hero.import')}</ButtonLink>
        </div>
      )}
    </section>
  );
}

const DOORS = [['patterns', '/profile/patterns'], ['thinking', '/profile/thinking'], ['openings', '/profile/openings'], ['week', '/report']] as const;

/** The other pages of the profile, as questions. */
export function LookCloser() {
  const t = useT();
  return (
    <nav aria-label={t('profile.nav.label')} className="c-boxed short-rest">
      <h2>{t('profile.closer.title')}</h2>
      <div className="short-doors">
        {DOORS.map(([k, href]) => (
          <div key={k} className="short-door">
            <Link href={href}>{t(`profile.closer.${k}`)}</Link>
            <p>{t(`profile.closer.${k}.text`)}</p>
          </div>
        ))}
      </div>
    </nav>
  );
}
