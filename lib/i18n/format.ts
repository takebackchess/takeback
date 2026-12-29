import type { Locale } from './config';

export const formatters = (locale: Locale) => ({
  // English as en-GB, day first, like `day` below
  date: (d: Date | number, o?: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, o).format(d),
  // "14 Oct 2026": English uses en-GB so the day comes first, as in every other locale here.
  day: (d: Date | number) => new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(d),
  // "14 Oct": a day in the current season, as a game column's head; English day first, as `day`
  dayMonth: (d: Date | number) => new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, { day: 'numeric', month: 'short' }).format(d),
  number: (n: number, o?: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, o).format(n),
  // "in 10 minutes", "in 3 hours", "tomorrow": the nearest whole minute, hour or day ahead of `now`. A midnight is a date
  // with no hour (when a position comes back): counted in calendar days, so never "in 4 hours" in the evening.
  fromNow: (at: number, now = Date.now()) => {
    const min = Math.max(1, Math.round((at - now) / 60_000)), midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
    const [n, unit]: [number, Intl.RelativeTimeFormatUnit] = at > now && at === midnight(at) ? [Math.round((at - midnight(now)) / 864e5), 'day'] : min < 60 ? [min, 'minute'] : min < 1440 ? [Math.round(min / 60), 'hour'] : [Math.round(min / 1440), 'day'];
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(n, unit);
  },
  percent: (x: number, o?: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, { style: 'percent', ...o }).format(x),
  percentRange: (lo: number, hi: number) => new Intl.NumberFormat(locale, { style: 'percent' }).formatRange(lo, hi),
});

/** Text for the clipboard or a file: without the invisible direction marks Intl puts before a signed number in
 *  Hebrew (U+200E before "-5%") or a pasted note may carry, which other apps show as stray characters. */
export const plain = (s: string) => s.replace(/\p{Bidi_Control}/gu, '');
