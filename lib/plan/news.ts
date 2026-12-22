import type { Tag } from '@/lib/analysis/tags';
import type { Judgement } from '@/lib/mastery';

// The home page's news line: what changed since the last visit on this device.
export const VISIT_KEY = 'blindspot:visit';
const SITTING_MS = 3 * 3600_000; // home page opens this close together are one sitting: the news stays put through it
const DAY = 864e5;

export type Verdicts = Partial<Record<Tag, Judgement>>;
/** Per device: the last open of the home page, and the sitting before it that "since" counts from. */
export type Visit = { since: number; verdicts: Verdicts /* the ledger at `since` */; last: number; latest: Verdicts };

/** The record after opening the home page at `at` with the ledger at `verdicts`: a new sitting moves `since` up to the
 *  previous one's last open. With no record, since a day ago. */
export function nextVisit(prev: Visit | undefined, at: number, verdicts: Verdicts): Visit {
  if (prev && at - prev.last < SITTING_MS) return { ...prev, last: at, latest: verdicts };
  return { since: prev?.last ?? at - DAY, verdicts: prev?.latest ?? verdicts, last: at, latest: verdicts };
}

const record = (x: unknown) => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A stored record, or undefined if it isn't a whole one (storage is the user's to edit). */
export function parseVisit(raw: string | null): Visit | undefined {
  try {
    const v = raw && JSON.parse(raw);
    return record(v) && Number.isFinite(v.since) && Number.isFinite(v.last) && record(v.verdicts) && record(v.latest) ? v : undefined;
  } catch { return undefined; }
}

/** The first ledger row (they come in JUDGEMENTS order, what moved first) whose verdict differs from a known earlier
 *  one. 'same' to 'measuring' is no news: a record from before the split, when 'same' also meant still measuring. */
export const moved = <R extends { tag: Tag; judgement: Judgement }>(rows: R[], before: Verdicts) =>
  rows.find((r) => before[r.tag] !== undefined && before[r.tag] !== r.judgement && !(before[r.tag] === 'same' && r.judgement === 'measuring'));

/** The news line's file fact (V13), from the departures (lib/openings/leftFile.ts) of the games since the last sitting:
 *  the newest one where you left your file (the preparation that slipped), else the newest where the opponent did (a
 *  position to prepare). It follows the biggest miss, which still leads the line. */
export function leftNews<L extends { date: number; who: 'you' | 'them' }>(left: L[]): L | undefined {
  const newest = [...left].sort((a, b) => b.date - a.date);
  return newest.find((l) => l.who === 'you') ?? newest[0];
}
