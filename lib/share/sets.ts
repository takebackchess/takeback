// Homework added from a link, kept as a settings row per set (no new table, no database upgrade). Like every settings
// row it is in backups and, for a signed-in player, in the synced copy. A share link's snapshot carries its summary.
import { db } from '@/lib/db';
import { cleanHomework, type Homework } from './homework';
import type { HomeworkResult } from './snapshot';
import type { Locale } from '@/lib/i18n/config';
import type { T } from '@/lib/i18n/t';

const PREFIX = 'homework:';
/** Per position: `first`, the first try's result; `solved`, solved on a try before its solution was shown; `shown`,
 *  its solution was shown before it was solved (it then never counts as solved, and isn't asked again). */
export type HomeworkResults = Record<number, { first: boolean; solved: boolean; shown?: true }>;
export type HomeworkSet = Homework & { id: string; added: number; results: HomeworkResults };

/** A stored set checked like a link's homework, or null: a corrupt row (a bad sync, a hand-edited backup) is skipped,
 *  never thrown on. Results keep only well-formed entries. */
export function validSet(v: unknown): HomeworkSet | null {
  if (typeof v !== 'object' || v === null) return null;
  const s = v as Partial<HomeworkSet>;
  if (typeof s.id !== 'string' || typeof s.added !== 'number' || typeof s.results !== 'object' || s.results === null || Array.isArray(s.results)) return null;
  const hw = cleanHomework(s);
  if (!hw) return null;
  const results: HomeworkResults = Object.fromEntries(Object.entries(s.results).flatMap(([k, r]) =>
    Number(k) >= 0 && Number(k) < hw.positions.length && typeof r === 'object' && r !== null && typeof r.first === 'boolean' && typeof r.solved === 'boolean'
      ? [[k, { first: r.first, solved: r.solved, ...(r.shown === true && !r.solved && { shown: true as const }) }]] : []));
  return { ...hw, id: s.id, added: s.added, results };
}

export async function listHomework(): Promise<HomeworkSet[]> {
  const rows = await db.settings.where('key').startsWith(PREFIX).toArray();
  return rows.flatMap((r) => validSet(r.value) ?? []).sort((a, b) => b.added - a.added);
}
export const getHomework = async (id: string) => validSet((await db.settings.get(PREFIX + id))?.value) ?? undefined;

/** Adds a set; adding it again keeps the results so far. */
export async function addHomework(id: string, hw: Homework, now: number): Promise<void> {
  const old = await getHomework(id);
  await db.settings.put({ key: PREFIX + id, value: { ...hw, id, added: old?.added ?? now, results: old?.results ?? {} } satisfies HomeworkSet });
}

/** A try's result: the first one sets `first`; once the solution was shown, nothing counts as solved. */
export const recordHomework = (id: string, index: number, solved: boolean) => record(id, index, (was) =>
  ({ first: was ? was.first : solved, solved: !!was?.solved || (solved && !was?.shown), ...(was?.shown && { shown: true }) }));

/** The solution was shown: recorded as shown, unless already solved. */
export const recordShown = (id: string, index: number) => record(id, index, (was) =>
  (was?.solved ? was : { first: was?.first ?? false, solved: false, shown: true }));

async function record(id: string, index: number, f: (was: HomeworkResults[number] | undefined) => HomeworkResults[number]): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const raw = (await db.settings.get(PREFIX + id))?.value, set = validSet(raw);
    if (!set) return;
    const results = { ...set.results, [index]: f(set.results[index]) };
    // onto the stored row, not the checked copy: a field a later build adds survives a result recorded here
    await db.settings.put({ key: PREFIX + id, value: { ...(raw as object), results } });
  });
}

export const removeHomework = (id: string) => db.settings.delete(PREFIX + id);

/** Per position (lib/share/snapshot.ts MARKS): solved first try, solved later, solution shown, tried and not solved, not tried. */
export const marksOf = (s: HomeworkSet) => s.positions.map((_, k) => {
  const r = s.results[k];
  return !r ? '-' : r.first ? 'f' : r.solved ? 'l' : r.shown ? 's' : 'x';
}).join('');

/** For a profile link: the counts, the link id, its due day, and a mark per position. */
export const summary = (s: HomeworkSet): HomeworkResult => {
  const r = Object.values(s.results);
  return { id: s.id, title: s.title, ...(s.due ? { due: s.due } : {}), total: s.positions.length,
    firstTry: r.filter((x) => x.first).length, solved: r.filter((x) => x.solved).length, marks: marksOf(s) };
};

/** Which puzzles were solved and which were not, in words, for the message to the coach. A shown solution is a miss. */
export function solvedLine(s: HomeworkSet, t: T, locale: Locale) {
  const nums = (want: string) => [...marksOf(s)].flatMap((m, i) => (want.includes(m) ? [String(i + 1)] : []));
  const solved = nums('fl'), missed = nums('sx'), total = s.positions.length;
  if (total > 1 && solved.length === total) return t('homework.allSolved');
  if (total > 1 && missed.length === total) return t('homework.noneSolved');
  // the word goes with "one or several", not with the number: 21 would be singular in Russian. English as en-GB: no comma before "and"
  const vars = (list: string[]) => ({ count: Math.min(list.length, 2), list: new Intl.ListFormat(locale === 'en' ? 'en-GB' : locale).format(list) });
  return [solved.length && t('homework.solved', vars(solved)), missed.length && t('homework.missed', vars(missed))].filter(Boolean).join(' ');
}

/** Whether a position still waits for an answer: neither solved nor its solution shown. */
export const open = (s: HomeworkSet, k: number) => !s.results[k]?.solved && !s.results[k]?.shown;

/** The first position still open, or undefined when none is. */
export const nextIndex = (s: HomeworkSet) => {
  const i = s.positions.findIndex((_, k) => open(s, k));
  return i < 0 ? undefined : i;
};

/** The next open position after `at`, round the set, `at` itself left out (it was just played); undefined: done. */
export const nextAfter = (s: HomeworkSet, at: number) => {
  const n = s.positions.length;
  return Array.from({ length: n - 1 }, (_, k) => (at + 1 + k) % n).find((k) => open(s, k));
};
