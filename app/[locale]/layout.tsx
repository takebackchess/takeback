import type { Metadata, Viewport } from "next";
import "../globals.css";
import "../comic.css";
import { Suspense } from "react";
import Nav, { NavBar } from "@/components/Nav";
import AutoSync from "@/components/AutoSync";
import CountVisit from "@/components/CountVisit";
import SiteStats from "@/components/SiteStats";
import WorkClock from "@/components/plan/WorkClock";
import RegisterSW from "@/components/RegisterSW";
import DbUpdatedBanner from "@/components/DbUpdatedBanner";
import DataNotice from "@/components/DataNotice";
import SaveFailed from "@/components/puzzle/SaveFailed";
import Arrival from "@/components/guide/Arrival";
import { I18nProvider } from "@/components/i18n/I18nProvider";
import { PrefsProvider } from "@/components/prefs/PrefsProvider";
import { body, condensed, hand, poster } from "@/lib/fonts";
import { isLocale, LOCALES } from "@/lib/i18n/config";
import { getT, routeMessages } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/t";
import { SUBMIT_SCRIPT, TAP_SCRIPT } from "@/lib/earlySubmit";
import { THEME_SCRIPT } from "@/lib/theme";
import { SITE_URL } from "@/lib/site";
import Link from "@/components/LocaleLink";
import FeedbackLink, { FeedbackLinkHere } from "@/components/feedback/FeedbackLink";

// The [locale] layout is the root layout, so <html lang> is right in the prerendered HTML.
// proxy.ts rewrites unprefixed paths to /en, so English keeps its URLs.
export const generateStaticParams = () => LOCALES.map((locale) => ({ locale }));

// The browser's own bar takes the hall green of the top bar, in both themes.
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#0c1226" }] };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    metadataBase: SITE_URL,
    title: t("meta.title"),
    description: t("meta.description"),
    twitter: { card: "summary_large_image" },
  };
}

const a = (href: string, s: string) => <a className="underline" href={href}>{s}</a>;

export default async function RootLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const t = await getT(locale);
  // suppressHydrationWarning: the theme script may set data-theme on <html> before React hydrates.
  return (
    <html data-look="comic"
      suppressHydrationWarning
      lang={locale}
      className={`${body.variable} ${condensed.variable} ${poster.variable} ${hand.variable} h-full antialiased`}
    >
      <head><script dangerouslySetInnerHTML={{ __html: `${THEME_SCRIPT};${SUBMIT_SCRIPT};${TAP_SCRIPT}` }} /></head>
      <body className="min-h-full"><I18nProvider locale={locale} messages={routeMessages(locale, "root")}><PrefsProvider>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-paper focus:px-4 focus:py-3 focus:text-ink">{t("skip.content")}</a>
        <Suspense fallback={<NavBar path={null} />}><Nav /></Suspense>
        <div className="flex min-h-svh min-w-0 flex-col">
        <DbUpdatedBanner />
        <SaveFailed />
        <div id="main" tabIndex={-1} className="mx-auto w-full max-w-[80rem] flex-1 min-h-svh outline-none">
          {/* usePathname() is request data: Suspense, as for <Nav> */}
          <Suspense fallback={null}><Arrival /></Suspense>
          {children}
        </div>
        {/* after the content, so its late arrival shifts nothing; usePathname() is request data: Suspense, as for <Nav> */}
        <Suspense fallback={null}><div className="mx-auto w-full max-w-[80rem]"><DataNotice /></div></Suspense>
        <RegisterSW />
        <AutoSync />
        <WorkClock />
        <CountVisit />
        {/* the scripts exist only on Vercel; usePathname() is request data: Suspense, as for <Nav> */}
        {process.env.VERCEL && <Suspense fallback={null}><SiteStats /></Suspense>}
        <footer className="mx-auto mt-auto w-full max-w-[80rem] px-4 pb-8 pt-16 text-sm text-ink-soft sm:px-6">
          <p className="max-w-[48rem]">
            {rich(t("footer.license"), {
              stockfish: (s) => a("https://github.com/nmrugg/stockfish.js", s),
              chessground: (s) => a("https://github.com/lichess-org/chessground", s),
              lichess: (s) => a("https://database.lichess.org/", s),
            })}
          </p>
          <p className="mt-2 flex flex-wrap gap-x-4 [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center">
            <Link className="underline" href="/about">{t("footer.about")}</Link>
            <Link className="underline" href="/learn#glossary">{t("footer.learn")}</Link>
            <Suspense fallback={<FeedbackLink />}><FeedbackLinkHere /></Suspense>
          </p>
        </footer>
        </div>
      </PrefsProvider></I18nProvider></body>
    </html>
  );
}
