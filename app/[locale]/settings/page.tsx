import { Section } from '@/components/settings/Section';
import { FORM, GROUP, GroupHead, Row } from '@/components/settings/Entry';
import Preferences from '@/components/settings/Preferences';
import LevelPicker from '@/components/settings/LevelPicker';
import StatSpeeds from '@/components/settings/StatSpeeds';
import ThemePicker from '@/components/settings/ThemePicker';
import BoardPicker from '@/components/settings/BoardPicker';
import BackupPanel from '@/components/settings/BackupPanel';
import AccountPanel from '@/components/settings/AccountPanel';
import WipePanel from '@/components/settings/WipePanel';
import TokenSettings from '@/components/masters/TokenSettings';
import LinksPanel from '@/components/share/LinksPanel';
import { sheetTitle } from '@/components/ui/Sheet';
import { PageHeader } from '@/components/ui';
import { getLocale, getT } from '@/lib/i18n/server';
import { LOCALES, LOCALE_NAMES, localeHref } from '@/lib/i18n/config';
import { unlistedMetadata } from '@/lib/seo';
import { rich } from '@/lib/i18n/t';
import Link from '@/components/LocaleLink';
import LocalePick from '@/components/i18n/LocalePick';

export const generateMetadata = () => unlistedMetadata('/settings', 'settings.title', 'settings.meta');

// The entry form: one sheet, a preference a row (label, control, note), the groups on ink rules. Training and
// Board and screen gather one-row settings; each still is a region of its own, named by its row's label.
export default async function SettingsPage() {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  return (
    <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <PageHeader title={<span className={`block ${sheetTitle()}`}>{t('settings.title')}</span>} />
      <div className={FORM}>
        <section aria-labelledby="training-h" className={GROUP}>
          <GroupHead id="training-h">{t('settings.group.training')}</GroupHead>
          <LevelPicker />
          <StatSpeeds />
        </section>
        <Preferences />
        <section aria-labelledby="look-h" className={GROUP}>
          <GroupHead id="look-h">{t('settings.group.look')}</GroupHead>
          <ThemePicker />
          <BoardPicker />
          <Section row aria-labelledby="lang-h">
            <Row label={t('settings.language.title')} labelId="lang-h">
              {/* Plain <a>: another locale is another root layout. It remembers the pick for the bare site URL. The
                  current one is ink, as a chosen option is. */}
              <ul aria-labelledby="lang-h" className="flex flex-wrap gap-x-3">
                {LOCALES.map((l) => (
                  <li key={l}>
                    <LocalePick locale={l} href={localeHref(l, '/settings')} hrefLang={l} lang={l} aria-current={l === locale ? 'true' : undefined}
                      className={`inline-flex min-h-11 items-center text-ink ${l === locale ? 'font-bold no-underline' : 'link'}`}>
                      {LOCALE_NAMES[l]}
                    </LocalePick>
                  </li>
                ))}
              </ul>
            </Row>
          </Section>
        </section>
        <AccountPanel />
        <LinksPanel />
        <TokenSettings />
        <BackupPanel />
        <WipePanel />
      </div>
      <p className="mt-3 text-sm text-ink-soft">
        {rich(t('settings.lead'), { link: (s) => <Link href="/about#where-h" className="link">{s}</Link> })}
      </p>
    </main>
  );
}
