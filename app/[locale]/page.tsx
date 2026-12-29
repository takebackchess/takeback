import OttoHome from "@/components/otto/OttoHome";
import OttoToday from "@/components/otto/OttoToday";
import Session from "@/components/home/Session";
import CoachTip from "@/components/coach/CoachTip";
import FindDoor from "@/components/openings/FindDoor";
import ReturningFlag from "@/components/home/ReturningFlag";
import { GuideProgress } from "@/components/guide/FirstWeek";
import { pageMetadata } from "@/lib/seo";
import { SITE_URL } from "@/lib/site";
import { Messages } from "@/components/i18n/Messages";

export const generateMetadata = () => pageMetadata("/", null, "otto.meta");

// The name Google shows above a search result; without it, it shows the bare address.
const SITE_NAME = JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Takeback', alternateName: ['Takeback Chess', SITE_URL.host], url: SITE_URL.href });

export default function Home() {
  return (
    <Messages route="home">
    <main className="pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: SITE_NAME }} />
      <ReturningFlag />
      {/* Returning players (a game in this browser; the flag is set before paint) skip the introduction:
          today's session shows instead (D12); the old dashboard is /overview. Someone new gets Otto's page; the introduction is /more. */}
      <div className="returning-show px-4 pt-10 sm:px-6 sm:pt-14 lg:[@media(max-height:46rem)]:pt-5">
        {/* the first week's one step comes with it: under the position, or first when nothing is due */}
        <GuideProgress><Session /></GuideProgress>
      </div>

      <OttoHome home />

      <div className="returning-show mx-auto max-w-[80rem] px-4 sm:px-6"><CoachTip area="home" /><OttoToday /><FindDoor once className="mt-8" /></div>
    </main>
    </Messages>
  );
}
