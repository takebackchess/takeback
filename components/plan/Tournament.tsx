'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/components/LocaleLink';
import { Button, Field } from '@/components/ui';
import { T } from '@/components/i18n/T';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { localeHref } from '@/lib/i18n/config';
import { isolated, ltr } from '@/lib/i18n/t';
import { savedSheets, type SavedSheet } from '@/lib/prep';
import { prepHref as sheetHref } from '@/lib/plan/plan';
import { dayKey, dayNumber } from '@/lib/plan/day';
import { markPrepFor, MAX_DAY_ROUNDS, MAX_EVENT_DAYS, NAME_MAX, removeTournament, roundsOn, roundTomorrow, setTournament, tournamentPhase, type Active } from '@/lib/plan/tournament';

/** A tournament as lib/plan/load.ts returns it: the stored event, its phase, the name to show, and `ahead`: a round
 *  still to play today or tomorrow; `brought`: it is over and games from it are here. */
export type Shown = Active & { event: string; sheet?: string; ahead?: boolean; brought?: boolean };

// the prep page opens its build form filled in from these (V12); in the fragment, which no server or log sees
const prepHref = (tour: Shown, opponent?: string) => {
  const q = new URLSearchParams({ ...(opponent && { opponent }), ...(tour.event && { event: tour.event }) }).toString();
  return q ? `/prep#${q}` : '/prep';
};

// the column's actions read as its links do: ink, underlined, flush with the lines around them, a full tap target
const ACTION = `link inline-flex min-h-11 items-center text-sm`;

/** T19: the one line about the coming event, on the plan and in the home Today block. `far` (more than ten days out)
 *  only on the plan, where events are set. With a round tomorrow, a link to prepare for it (U12); with a round ahead
 *  today or tomorrow, the next opponent's name to prepare for (V12). */
export function TournamentLine({ tour, far = false }: { tour?: Shown; far?: boolean }) {
  const t = useT();
  if (!tour || (tour.phase === 'far' && !far)) return null;
  const event = tour.event || t('tournament.unnamed');
  const key = tour.phase === 'soon' ? 'tournament.soon' : tour.phase === 'light' || tour.phase === 'calm' ? 'tournament.light' : 'tournament.far';
  return (
    <>
      <p data-testid="tournament-line">
        <bdi className="font-semibold">{event}</bdi>{' '}
        {tour.phase === 'during' ? t('tournament.during')
          : tour.phase === 'after' ? <T k={tour.brought ? 'tournament.brought' : 'tournament.after'} components={{ link: (s) => <Link className="link" href={tour.brought ? '/games' : '/import'}>{s}</Link> }} />
          : t(key, { count: tour.until })}
        {/* the sheets saved from here on join this event (lib/plan/tournament.ts linkNewSheets) */}
        {roundTomorrow(tour) && <>{' '}<Link className="link" href={prepHref(tour)}
          onClick={() => void markPrepFor(tour.id, Date.now())}>{t('tournament.prepTomorrow')}</Link></>}
      </p>
      {tour.ahead && <NextRound tour={tour} />}
    </>
  );
}

/** V12, once the pairings are out: the next opponent's name opens the prep form for them; the sheet saved joins the event. */
function NextRound({ tour }: { tour: Shown }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const go = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('opponent') ?? '').trim();
    if (!name) return;
    void markPrepFor(tour.id, Date.now());
    router.push(localeHref(locale, prepHref(tour, name)));
  };
  return (
    <form data-testid="tournament-next" onSubmit={go} className="mt-2 flex flex-wrap items-end gap-3">
      <div className="w-60 max-w-full">
        <Field label={t('tournament.next')}><input name="opponent" required maxLength={NAME_MAX} autoComplete="off" /></Field>
      </div>
      <Button type="submit">{t('tournament.prepare')}</Button>
    </form>
  );
}

const roundsList = (ev: Active) => Array.from({ length: ev.days }, (_, i) => roundsOn(ev, i));

/** On the plan page: the events set, each to change or remove, and a new one to add. */
export function TournamentForm({ events, onChange }: { events: Active[]; onChange: () => void }) {
  const t = useT();
  const locale = useLocale();
  const [editing, setEditing] = useState<Active | 'new'>();
  const [sheets, setSheets] = useState<SavedSheet[]>([]);
  // again when the events change: a sheet saved on /prep joins its event then (linkNewSheets)
  useEffect(() => {
    let alive = true;
    savedSheets().catch(() => []).then((s) => alive && setSheets(s));
    return () => { alive = false; };
  }, [events]);
  const dates = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const done = () => { setEditing(undefined); onChange(); };
  const remove = async (id: string) => { await removeTournament(id); done(); };
  return (
    <div>
      {events.length > 0 && (
        <ul data-testid="tournament-events" className="mt-2 divide-y divide-rule-soft">
          {events.map((ev) => (
            <li key={ev.id} className="flex flex-wrap items-baseline gap-x-3">
              <bdi className="font-semibold">{ev.name || t('tournament.unnamed')}</bdi>
              {/* W26: the dates it runs, the rounds each day, and whom the sheets attached prepare for */}
              <span className="text-sm text-ink-soft tabular-nums">{dates.formatRange(dayNumber(ev.start) * 864e5, (dayNumber(ev.start) + ev.days - 1) * 864e5)}</span>
              <span className="text-sm text-ink-soft tabular-nums">{isolated(t('tournament.summaryRounds', { count: roundsList(ev).reduce((a, b) => a + b, 0), list: ltr(roundsList(ev).join(' + ')) }))}</span>
              {sheets.filter((s) => ev.prep.includes(s.key)).map((s) => (
                <Link key={s.key} className={ACTION} href={sheetHref(s.key)}>{t('tournament.summaryPrep', { names: s.name || s.event })}</Link>
              ))}
              <button type="button" className={ACTION} onClick={() => setEditing(ev)}>{t('tournament.edit')}</button>
              <button type="button" className={`${ACTION} text-danger`} onClick={() => void remove(ev.id)}>{t('tournament.remove')}</button>
            </li>
          ))}
        </ul>
      )}
      {editing
        ? <EventForm key={editing === 'new' ? 'new' : editing.id} ev={editing === 'new' ? undefined : editing} onDone={done} onCancel={() => setEditing(undefined)} />
        : <button type="button" className={ACTION} onClick={() => setEditing('new')}>{t('tournament.add')}</button>}
    </div>
  );
}

function EventForm({ ev, onDone, onCancel }: { ev?: Active; onDone: () => void; onCancel: () => void }) {
  const t = useT();
  const [sheets, setSheets] = useState<SavedSheet[]>();
  const [days, setDays] = useState(String(ev?.days ?? 1)); // one round count per day
  const [over, setOver] = useState(false);
  // read while the form is open, not once on opening it: the plan page stays mounted (hidden) while a sheet is saved on
  // /prep, and showing it again runs this effect again
  useEffect(() => {
    let alive = true;
    savedSheets().catch(() => []).then((s) => alive && setSheets(s));
    return () => { alive = false; };
  }, []);
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const start = String(f.get('start'));
    // an event over before yesterday would be saved and never shown: say so and keep the form open
    if (tournamentPhase({ start, days: Number(f.get('days')) }, dayKey(Date.now())).phase === 'over') return setOver(true);
    await setTournament({ id: ev?.id ?? Date.now().toString(36), start, days: Number(f.get('days')),
      name: String(f.get('name') ?? ''), prep: f.getAll('prep').map(String), rounds: f.getAll('rounds').map(Number) });
    onDone();
  };
  return (
    <form onSubmit={save} aria-label={t('tournament.title')} className="mt-3 grid gap-3 border-y border-rule-soft py-4">
      <p className="note text-sm text-ink-soft">{t('tournament.lead')} {t('tournament.otb')}</p>
      <Field label={t('tournament.start')}><input type="date" name="start" required defaultValue={ev?.start} aria-invalid={over || undefined} onChange={() => setOver(false)} /></Field>
      <Field label={t('tournament.days')}><input type="number" name="days" required min={1} max={MAX_EVENT_DAYS} value={days} inputMode="numeric"
        onChange={(e) => setDays(e.target.value)} /></Field>
      <Field label={t('tournament.name')}><input name="name" maxLength={NAME_MAX} defaultValue={ev?.name} autoComplete="off" /></Field>
      {/* V12: rounds by day, e.g. two on a double-round day, none on a rest day */}
      <fieldset className="sm:col-span-2">
        <legend className="font-medium">{t('tournament.rounds')}</legend>
        <div className="flex flex-wrap gap-3">
          {Array.from({ length: Number.isInteger(Number(days)) ? Math.min(MAX_EVENT_DAYS, Math.max(1, Number(days))) : 1 }, (_, i) => (
            <div key={i} className="w-20">
              <Field label={t('tournament.roundDay', { n: i + 1 })}>
                <input type="number" name="rounds" required min={0} max={MAX_DAY_ROUNDS} defaultValue={ev && i < ev.days ? roundsOn(ev, i) : 1} inputMode="numeric" />
              </Field>
            </div>
          ))}
        </div>
      </fieldset>
      <fieldset className="sm:col-span-2">
        <legend className="font-medium">{t('tournament.prep')}</legend>
        {sheets?.length === 0 && (
          <p className="note text-sm text-ink-soft"><T k="tournament.noSheets" components={{ link: (s) => <Link className="underline" href="/prep">{s}</Link> }} /></p>
        )}
        {sheets?.map((s) => (
          <label key={s.key} className="flex min-h-11 items-center gap-2">
            <input type="checkbox" name="prep" value={s.key} defaultChecked={ev?.prep.includes(s.key)} />
            <bdi>{s.event}</bdi>
          </label>
        ))}
      </fieldset>
      {over && <p role="alert" className="font-bold text-danger">{t('tournament.over')}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit">{t('tournament.save')}</Button>
        <Button onClick={onCancel}>{t('tournament.cancel')}</Button>
      </div>
    </form>
  );
}
