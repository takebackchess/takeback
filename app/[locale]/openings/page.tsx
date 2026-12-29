import Link from '@/components/LocaleLink';
import { figurines } from '@/components/chess/San';
import FindDoor from '@/components/openings/FindDoor';
import KeptGame from '@/components/openings/KeptGame';
import { OttoSays } from '@/components/mascot/OttoSays';
import MiniBoard from '@/components/openings/MiniBoard';
import OwnCount from '@/components/openings/OwnCount';
import { ButtonLink, PageHeader, SectionHead } from '@/components/ui';
import { getLocale, getT } from '@/lib/i18n/server';
import { after, guide, GUIDES, loadBasics, loadGuide, numbered, type GuideId } from '@/lib/openings/guides';
import { pageMetadata } from '@/lib/seo';

export const generateMetadata = () => pageMetadata('/openings', 'openings.title', 'openings.lead');

const ROW = 'relative flex gap-4 border-b border-rule-soft py-4 hover:bg-surface-2 focus-within:bg-surface-2';
const ROW_LINK = "text-title font-bold no-underline after:absolute after:inset-0 after:content-['']";

// The home of openings: how to play any of them, the guides, and board play. The player's figures are on /profile/openings.
export default async function OpeningsPage() {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const [basics, ...texts] = await Promise.all([loadBasics(locale), ...GUIDES.map((g) => loadGuide(locale, g.id))]);
  const words = new Map(GUIDES.map((g, i) => [g.id, texts[i]]));
  const names = Object.fromEntries(GUIDES.map((g) => [g.id, words.get(g.id)!.name])) as Record<GuideId, string>;
  const moves = (id: GuideId) => { const g = guide(id)!; return g.line.slice(0, g.start).map((m, i) => (i % 2 ? m : numbered(g.line, i))).join(' '); };
  return (
    <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <PageHeader art="openings" title={t('openings.title')} lead={t('openings.lead')} />
      <div className="space-y-14">
        <FindDoor primary />

        <section aria-labelledby="basics-h" className="flex flex-col gap-x-10 gap-y-5 sm:flex-row sm:items-center">
          <MiniBoard fen={after(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O']).fen} className="w-40 shrink-0" />
          <div className="max-w-[44rem] space-y-3">
            <h2 id="basics-h" className="text-section font-display font-bold">{basics.name}</h2>
            <OttoSays pose="point">{t('openings.basics.row')} {basics.suits}</OttoSays>
            <ButtonLink href="/openings/basics">{t('openings.basics.go')}</ButtonLink>
          </div>
        </section>

        <section aria-labelledby="play-h" className="space-y-3">
          <SectionHead id="play-h">{t('openings.play.title')}</SectionHead>
          <p className="max-w-[40rem]">{t('openings.play.lead')}</p>
          <KeptGame names={names} />
          <ButtonLink href="/openings/play">{t('openings.play.choose')}</ButtonLink>
        </section>

        <section aria-labelledby="guides-h">
          <SectionHead id="guides-h">{t('openings.guides')}</SectionHead>
          <p className="mt-2 max-w-[40rem]">{t('openings.guides.lead')}</p>
          <div className="mt-6 grid gap-x-12 gap-y-10 lg:grid-cols-2">
            {(['w', 'b'] as const).map((side) => (
              <div key={side}>
                <h3 id={`side-${side}`} className="font-bold">{t(`openings.side.${side}`)}</h3>
                <ul aria-labelledby={`side-${side}`} className="mt-2 border-t-[1.5px] border-ink">
                  {GUIDES.filter((g) => g.side === side).map((g) => (
                    <li key={g.id} className={ROW}>
                      <MiniBoard fen={after(g.line, g.start).fen} black={side === 'b'} className="w-24 shrink-0 self-start sm:w-28" />
                      <div className="min-w-0 space-y-1">
                        <h4><Link href={`/openings/${g.id}`} className={ROW_LINK}>{names[g.id]}</Link></h4>
                        <p className="text-ink-soft tabular-nums">{figurines(moves(g.id))} <OwnCount id={g.id} /></p>
                        <p>{words.get(g.id)!.suits}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="own-h">
          <SectionHead id="own-h">{t('openings.own.title')}</SectionHead>
          <ul className="mt-2 border-t-[1.5px] border-ink">
            {([['/profile/openings', 'openings.own.stats', 'openings.own.statsLine'], ['/puzzles/repertoire', 'nav.repertoire', 'openings.own.repLine']] as const).map(([href, name, line]) => (
              <li key={href} className={`${ROW} flex-wrap gap-y-1 !py-3`}>
                <Link href={href} className={ROW_LINK}>{t(name)}</Link>
                <p className="self-center text-ink-soft">{t(line)}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
