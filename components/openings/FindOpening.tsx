'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import { ButtonLink, PageHeader, Placeholder, SectionHead } from '@/components/ui';
import { db } from '@/lib/db';
import { movesOf } from '@/lib/games';
import { LEAD_GAMES } from '@/lib/openings';
import { addPicks, getPicks, type Picks } from '@/lib/openings/picks';
import { centreFits, MIN_GAMES, roleFits, TRY, type CentreFit, type RoleFit } from '@/lib/openings/fit';
import { after, guide, guideFor } from '@/lib/openings/guides';
import { countsInStats } from '@/lib/stats';
import MiniBoard from './MiniBoard';
import { useOpeningNames } from './names';
import TryThree, { type Words } from './TryThree';

const LATEST = 300; // how you play now, and no more rows than a phone reads at once
type Fit = { games: number; centres: CentreFit[]; roles: RoleFit[]; picks: Picks };

async function load(): Promise<Fit> {
  const [counts, picks] = await Promise.all([countsInStats(), getPicks()]);
  const games = (await db.games.where('analysis').equals('done').toArray()).filter(counts).sort((a, b) => b.date - a.date).slice(0, LATEST);
  if (games.length < LEAD_GAMES) return { games: games.length, centres: [], roles: [], picks };
  const moves = await movesOf(games.map((g) => g.id)), centres = centreFits(games, moves);
  return { games: games.length, centres, roles: roleFits(games, moves, centres), picks };
}

/** Which opening to play: from your own games where there are enough of them, else by trying three on the board. */
export default function FindOpening({ words }: { words: Words }) {
  const t = useT();
  const asked = useSearchParams().get('try');
  const [fit, setFit] = useState<Fit>();
  useEffect(() => {
    let live = true;
    load().catch((): Fit => ({ games: 0, centres: [], roles: [], picks: {} })).then((f) => { if (live) setFit(f); }); // nothing to read: the board is enough
    addPicks({ seen: true }).catch(() => {}); // Today stops pointing here
    return () => { live = false; };
  }, []);
  if (!fit) return <Placeholder label={t('puzzles.loading')} className="h-96" />;
  const few = fit.games < LEAD_GAMES, side = asked === 'w' || asked === 'b' ? asked : few ? 'w' : undefined;
  return side ? <TryThree key={side} side={side} words={words} few={few} /> : <Yours fit={fit} words={words} />;
}

function Yours({ fit: { games, centres, roles, picks }, words }: { fit: Fit; words: Words }) {
  const t = useT(), locale = useLocale(), named = useOpeningNames();
  const per10 = (x: number) => (x * 10).toLocaleString(locale, { maximumFractionDigits: 1 });
  const verdict = (c: string) => centres.find((x) => x.centre === c)?.verdict;
  return (
    <>
      <PageHeader art="openings" title={t('openings.find.title')} lead={t('openings.find.lead', { count: games })} />
      <div className="space-y-14">
        <section aria-labelledby="find-roles" data-testid="find-roles">
          <SectionHead id="find-roles">{t('openings.find.roles')}</SectionHead>
          <ul className="mt-3 border-t-[1.5px] border-ink">
            {roles.map(({ role, now, advice, next }) => {
              const own = now && guideFor(now.name)?.id;
              return (
                <li key={role} data-testid={`find-${role}`} className="space-y-1 border-b border-rule-soft py-3">
                  <h3 className="text-title font-bold">{t(`openings.find.role.${role}`)}{now && `: ${own ? words[own].name : named(now.name)}`}</h3>
                  <p className="max-w-[40rem]">{!now ? t('openings.find.noGames') : advice === 'few' ? t('openings.find.few', { count: now.games }) : t(`openings.find.${advice}`)}</p>
                  {next && <p className="max-w-[40rem]">{t(`openings.find.next.${TRY[role].centre}.${verdict(TRY[role].centre) as 'better' | 'worse'}`)} <Link href={`/openings/${next}`} className="link inline-block min-h-11 content-center font-bold">{words[next].name}</Link></p>}
                  <p className="flex flex-wrap gap-x-5">
                    {own && <Link href={`/openings/${own}`} aria-label={`${t('openings.profile.guide')}: ${words[own].name}`} className="link min-h-11 content-center">{t('openings.profile.guide')}</Link>}
                    {advice === 'few' && !next && (role === 'd4'
                      ? <Link href="/openings#guides-h" className="link min-h-11 content-center">{t('openings.all')}</Link>
                      : <Link href={`/openings/find?try=${role === 'w' ? 'w' : 'b'}`} className="link min-h-11 content-center">{t(`openings.find.try.${role === 'w' ? 'w' : 'b'}`)}</Link>)}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="find-centres" data-testid="find-centres">
          <SectionHead id="find-centres">{t('openings.find.centres')}</SectionHead>
          <p className="mt-2 max-w-[40rem]">{t('openings.find.centresText')}</p>
          <ul className="mt-4 grid gap-x-10 gap-y-6 lg:grid-cols-2">
            {centres.map((c) => (
              <li key={c.centre} data-testid={`find-${c.centre}`} data-verdict={c.verdict} className="flex gap-4">
                <MiniBoard fen={after(guide(c.centre === 'open' ? 'scotch' : 'french')!.line).fen} className="w-28 shrink-0 self-start" />
                <div className="min-w-0 space-y-1">
                  <h3 className="font-bold">{t(`openings.find.${c.centre}`)}</h3>
                  <p>{t(`openings.find.${c.centre}.text`)}</p>
                  <p className="font-bold">{c.verdict === 'few' ? t('openings.find.verdict.few', { n: c.games, total: MIN_GAMES }) : t(`openings.find.verdict.${c.verdict}`)}</p>
                  {c.verdict !== 'few' && (
                    <details>
                      <summary className="link min-h-11 cursor-pointer content-center">{t('openings.find.figures')}</summary>
                      <p>{t('openings.find.rates', { count: c.games, mine: per10(c.mine), theirs: per10(c.theirs) })}</p>
                      <p>{t('openings.find.ratesElse', { mine: per10(c.elseMine), theirs: per10(c.elseTheirs) })}</p>
                    </details>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="find-try" className="space-y-3">
          <SectionHead id="find-try">{t('openings.find.tryTitle')}</SectionHead>
          <p className="max-w-[40rem]">{t('openings.find.tryText')}</p>
          {(['w', 'b'] as const).map((s) => picks[s] && <p key={s}><Link href={`/openings/${picks[s]}`} className="link inline-block min-h-11 content-center">{t(`openings.find.yours.${s}`, { name: words[picks[s]].name })}</Link></p>)}
          <div className="flex flex-wrap gap-3">
            <ButtonLink variant="primary" href="/openings/find?try=w">{t('openings.find.try.w')}</ButtonLink>
            <ButtonLink variant="secondary" href="/openings/find?try=b">{t('openings.find.try.b')}</ButtonLink>
          </div>
        </section>
      </div>
    </>
  );
}
