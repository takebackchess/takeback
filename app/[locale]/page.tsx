import Link from '@/components/LocaleLink';
import Hero from "@/components/home/Hero";
import TrainBoards from "@/components/home/TrainBoards";
import SampleSession from "@/components/home/SampleSession";
import StartHere from "@/components/home/StartHere";
import Session from "@/components/home/Session";
import CoachTip from "@/components/coach/CoachTip";
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/t";
import ReturningFlag from "@/components/home/ReturningFlag";
import { GuideProgress } from "@/components/guide/FirstWeek";
import { OttoSays } from "@/components/mascot/OttoSays";
import { pageMetadata } from "@/lib/seo";
import { Messages } from "@/components/i18n/Messages";

export const generateMetadata = () => pageMetadata("/", null, "home.meta");

const HOW = [1, 2, 3] as const;
const TRUST = ["local", "engine", "open"] as const;
// D13: the landing page is ruled like the chart, not boxed: a display-face head, an ink rule, then the rows.
const HEAD = 'font-display text-[2rem] font-bold leading-[2.125rem] text-balance lg:text-headline';

export default async function Home() {
  const t = await getT();
  return (
    <Messages route="home">
    <main className="pb-16">
      <ReturningFlag />
      {/* Returning players (a game in this browser; the flag is set before paint) skip the introduction:
          today's session shows instead (D12); the old dashboard is /overview. */}
      <div className="returning-show px-4 pt-10 sm:px-6 sm:pt-14 lg:[@media(max-height:46rem)]:pt-5">
        {/* the first week's one step comes with it: under the position, or first when nothing is due */}
        <GuideProgress><Session /></GuideProgress>
      </div>

      <Hero />

      <div className="mx-auto max-w-[80rem] px-4 sm:px-6">
      <section aria-labelledby="train-h" className="returning-hide mt-16">
        <h2 id="train-h" className={`${HEAD} scroll-mt-20`}>{t("home.train.title")}</h2>
        <div className="mt-6"><TrainBoards /></div>
        <OttoSays about className="mt-14 max-w-[42rem]">{t("home.otto")}</OttoSays>
      </section>

      <SampleSession />

      <section aria-labelledby="how-h" className="returning-hide mt-20">
        <h2 id="how-h" className={`${HEAD} scroll-mt-20`}>{t("home.how.title")}</h2>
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
      </div>
    </main>
    </Messages>
  );
}
