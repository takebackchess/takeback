import EngineDemo from '@/components/EngineDemo';
import Link from '@/components/LocaleLink';
import { PageHeader, SectionHead } from '@/components/ui';
import { getT } from '@/lib/i18n/server';
import { rich, type MsgKey } from '@/lib/i18n/t';
import { pageMetadata } from '@/lib/seo';

export const generateMetadata = () => pageMetadata('/about', 'about.metaTitle', 'about.lead');

// Reference layout on a ruled sheet (D13, as /guide): each section on a 1.5px ink rule, the head in a narrow column,
// the text beside it; prose never gets a box.
const ROW = 'grid gap-x-12 gap-y-3 border-t-[1.5px] border-ink pb-10 pt-3 first:border-t-0 first:pt-0 lg:grid-cols-[14rem_minmax(0,1fr)]';
function ext(href: string) {
  return function ExternalLink(s: string) {
    return <a className="link" href={href} rel="noreferrer">{s}</a>;
  };
}

const SOURCES = [
  ['about.sources.lichess', 'https://lichess.org/api'],
  ['about.sources.chesscom', 'https://www.chess.com/news/view/published-data-api'],
  ['about.sources.puzzles', 'https://database.lichess.org/#puzzles'],
  ['about.sources.masters', 'https://lichess.org/api#tag/Opening-Explorer'],
  ['about.sources.wikipedia', 'https://en.wikipedia.org/'],
] as const;

const LICENCES = [
  ['about.licences.app', 'https://www.gnu.org/licenses/gpl-3.0.html'],
  ['about.licences.source', 'https://github.com/takebackchess/takeback'],
  ['about.licences.stockfish', 'https://github.com/nmrugg/stockfish.js'],
  ['about.licences.chessground', 'https://github.com/lichess-org/chessground'],
  ['about.licences.puzzles', 'https://creativecommons.org/publicdomain/zero/1.0/'],
] as const;

// Where your data goes (U8): checked against lib/sync.ts, lib/server/store.ts, app/api/** and the browser's own fetches
const PLACES = ['browser', 'proxy', 'synced', 'key', 'links', 'feedback', 'counts', 'visits', 'lichess', 'chesscom', 'wikibooks'] as const;
const COLS = ['place', 'what', 'who', 'long'] as const;

// A static server page (ruling 5): method, data sources, licences, privacy, and the engine check.
export default async function AboutPage() {
  const t = await getT();
  const section = (id: 'method' | 'sources' | 'licences' | 'privacy', children: React.ReactNode) => (
    <section aria-labelledby={`${id}-h`} className={ROW}>
      <SectionHead id={`${id}-h`}>{t(`about.${id}.title`)}</SectionHead>
      <div className="min-w-0 max-w-[40rem] space-y-3">{children}</div>
    </section>
  );
  const list = (items: readonly (readonly [MsgKey, string])[]) => (
    <ul className="list-disc space-y-2 ps-6">
      {items.map(([k, href]) => <li key={k}>{rich(t(k), { link: ext(href) })}</li>)}
    </ul>
  );
  return (
    <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <PageHeader title={t('about.title')} lead={t('about.lead')} />
      <div className="border-b-[1.5px] border-ink">
        {section('method', (
          <>
            <ol className="list-decimal space-y-2 ps-6">
              {(['import', 'analyse', 'profile', 'train', 'measure'] as const).map((s) => <li key={s}>{t(`about.method.${s}`)}</li>)}
            </ol>
            <p><Link className="link inline-flex min-h-11 items-center" href="/guide">{t('guide.link')}</Link></p>
          </>
        ))}
        {section('sources', list(SOURCES))}
        {section('licences', list(LICENCES))}
        {section('privacy', (
          <>
            <p>{t('about.privacy.local')}</p>
            <p>{t('about.privacy.leaves')}</p>
          </>
        ))}
        <section aria-labelledby="where-h" className={ROW}>
          <SectionHead id="where-h" className="scroll-mt-6">{t('about.where.title')}</SectionHead>
          <p className="min-w-0 max-w-[40rem] font-semibold">{t('about.where.e2e')}</p>
          {/* below md each place is a block of labelled lines (the header row hidden), so the page never scrolls sideways */}
          <table className="w-full min-w-0 text-sm lg:col-span-2 max-md:block">
            <caption className="sr-only">{t('about.where.caption')}</caption>
            <thead className="max-md:hidden">
              <tr>
                {COLS.map((c) => <th key={c} scope="col" className="border-b border-rule pb-2 pe-4 text-start align-bottom">{t(`about.where.col.${c}`)}</th>)}
              </tr>
            </thead>
            <tbody className="max-md:block">
              {PLACES.map((p) => (
                <tr key={p} className="border-b border-rule max-md:block max-md:py-3">
                  <th scope="row" className="py-3 pe-4 text-start align-top font-semibold max-md:block max-md:py-0">{t(`about.where.${p}.place`)}</th>
                  {(['what', 'who', 'long'] as const).map((c) => (
                    <td key={c} className="py-3 pe-4 align-top max-md:block max-md:py-1">
                      <span className="block text-ink-soft md:hidden">{t(`about.where.col.${c}`)}</span>
                      {t(`about.where.${p}.${c}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section aria-labelledby="engine-h" className={ROW}>
          <SectionHead id="engine-h">{t('home.engine.title')}</SectionHead>
          <div className="min-w-0 max-w-[40rem] space-y-3">
            <p>{t('home.engine.lead')}</p>
            <EngineDemo />
          </div>
        </section>
      </div>
    </main>
  );
}
