const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar day, YYYY-MM-DD. */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A day key as a day count (days since 1 January 1970), for arithmetic on calendar days without time zones. */
export const dayNumber = (day: string) => { const [y, m, d] = day.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };

/** Whole calendar days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

/** A well-formed day key of a real date. */
export const isDayKey = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(dayNumber(v) * 864e5).toISOString().startsWith(v);

/** What was done or put away on a page today: empty again on a new local day. A left page waits in a hidden <Activity>
 *  with its refs, so a plain Set would keep yesterday's items away. */
export class DaySet {
  private day = '';
  private ids = new Set<string>();
  today(now = Date.now()): Set<string> {
    const day = dayKey(now);
    if (day !== this.day) { this.day = day; this.ids = new Set(); }
    return this.ids;
  }
}
