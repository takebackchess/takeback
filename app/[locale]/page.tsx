import Link from '@/components/LocaleLink';
import HomeDemo from "@/components/home/HomeDemo";
import SampleSession from "@/components/home/SampleSession";
import StartHere, { FirstStep } from "@/components/home/StartHere";
import Session from "@/components/home/Session";
import CoachTip from "@/components/coach/CoachTip";
import { BOX as PANEL } from '@/components/ui';
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/t";
import ReturningFlag, { NewVisitor } from "@/components/home/ReturningFlag";
import { GuideProgress } from "@/components/guide/FirstWeek";
import { OttoSays } from "@/components/mascot/OttoSays";
import { pageMetadata } from "@/lib/seo";
import { Messages } from "@/components/i18n/Messages";

export const generateMetadata = () => pageMetadata("/", null, "home.meta");

// Strongest first: the drills built from your own games, then how progress is proven, then board vision.
const TRAIN = [["critical", "/puzzles/critical"], ["playout", "/puzzles/playout"], ["repertoire", "/puzzles/repertoire"], ["mastery", "/profile"], ["seasons", "/plan"], ["vision", "/memory"]] as const;
const HOW = [1, 2, 3] as const;
const TRUST = ["local", "engine", "open"] as const;
const BOX = `${PANEL} p-4`;
// D13: the landing page is ruled like the chart, not boxed: a display-face head, an ink rule, then the rows.
const HEAD = 'font-display text-[2rem] font-bold leading-[2.125rem] text-balance lg:text-headline';

export default async function Home() {
  const t = await getT();
  return (
    <Messages route="home">
    <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14 lg:[@media(max-height:46rem)]:pt-5">
      <ReturningFlag />
      {/* Returning players (a game in this browser; the flag is set before paint) skip the introduction:
          today's session shows instead (D12); the old dashboard is /overview. */}
      <div className="returning-show">
        {/* the first week's one step comes with it: under the position, or first when nothing is due */}
        <GuideProgress><Session /></GuideProgress>
      </div>

      <section aria-labelledby="hero-h" className="returning-hide grid items-center gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] md:gap-14">
        <div>
          <NewVisitor><h1 id="hero-h" className="max-w-[18ch] text-headline font-semibold text-ink sm:text-display lg:[@media(max-height:46rem)]:text-[4rem] lg:[@media(max-height:46rem)]:leading-[3.875rem]">{t("home.hero.title")}</h1></NewVisitor>
          <p className="mt-5 max-w-[34rem] text-title font-normal text-ink-soft">{t("home.hero.lead")}</p>
          <FirstStep />
          <OttoSays about className="mt-6 max-w-[34rem]">{t("home.otto")}</OttoSays>
          <p className="mt-4 max-w-[34rem] text-sm text-ink-soft">{t("home.trust.open.title")}. {t("home.trust.engine.title")}. {t("home.trust.local.title")}.</p>
        </div>
        <div id="example" className={`w-full max-w-[24rem] scroll-mt-20 ${BOX}`}>
          <HomeDemo />
        </div>
      </section>

      <SampleSession />

      <section aria-labelledby="how-h" className="returning-hide mt-20">
        <h2 id="how-h" className={HEAD}>{t("home.how.title")}</h2>
        <ol className="mt-5 grid gap-x-10 gap-y-8 md:grid-cols-3">
          {HOW.map((n) => (
            <li key={n} className="border-t-[1.5px] border-ink pt-3">
              <p className="flex items-baseline gap-3 text-title font-bold text-ink"><span className="font-num text-section font-bold leading-none text-accent">{n}</span>{t(`home.how.${n}`)}</p>
              <p className="mt-2 text-ink-soft">{t(`home.how.${n}.text`)}</p>
              {/* W28: over-the-board players bring PGN files, not a site's name */}
              {n === 1 && <p data-testid="home-pgn" className="mt-2 text-sm text-ink-soft">{rich(t("home.how.1.pgn"), { link: (s) => <Link className="link" href="/import">{s}</Link> })}</p>}
            </li>
          ))}
        </ol>
        <p className="mt-6"><Link className="inline-flex min-h-11 items-center link" href="/guide">{t("guide.link")}</Link></p>
      </section>

      <section aria-labelledby="train-h" className="returning-hide mt-20">
        <h2 id="train-h" className={HEAD}>{t("home.train.title")}</h2>
        <ul className="mt-5 border-t-[1.5px] border-ink">
          {TRAIN.map(([key, href]) => (
            <li key={key} className="grid gap-x-10 gap-y-1 border-b border-rule py-4 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
              <Link href={href} className="text-title font-bold text-ink no-underline hover:underline">{t(`home.train.${key}`)}</Link>
              <p className="max-w-[46rem] text-ink-soft">{t(`home.train.${key}.text`)}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-ink-soft">{t("home.train.sync")}</p>
      </section>

      {/* what a sceptical player asks first: what leaves the device, and what it costs */}
      <section aria-labelledby="trust-h" className="returning-hide mt-20">
        <h2 id="trust-h" className={HEAD}>{t("home.trust.title")}</h2>
        <ul className="mt-5 grid gap-x-10 gap-y-8 md:grid-cols-3">
          {TRUST.map((key) => (
            <li key={key} className="border-t-[1.5px] border-ink pt-3">
              <p className="text-title font-bold text-ink">{t(`home.trust.${key}.title`)}</p>
              <p className="mt-2 text-ink-soft">{t(`home.trust.${key}.text`)}</p>
            </li>
          ))}
        </ul>
      </section>

      <div className="returning-hide"><StartHere /></div>

      <CoachTip area="home" />
    </main>
    </Messages>
  );
}
