// The Guide page's one source: the loop the app runs (your games, what went wrong, today's work, training, what comes
// back, the check in your next games) and the pages that belong to each step. app/[locale]/guide/page.tsx draws it;
// lib/guide.test.ts holds it to the route files and the Index, so a new page has to be placed here.
// The first-week list is lib/firstWeek.ts: the home page imports that, and would ship every key named in this file.
import type { MsgKey } from '@/lib/i18n/t';

/** One row of a step. `href`: where its name links (absent: it lives inside the page named beside it). `page`: the
 *  route the row is about, where the link can only go to its list (a game's review is opened from Games). A name or
 *  text the app already has is used as it is. */
export type Feature = { id: string; href?: string; page?: string; name: MsgKey; text: MsgKey };
export type Group = { id: string; features: readonly Feature[] };

const key = (k: string) => k as MsgKey; // lib/guide.test.ts checks every key is an English message
// a row with words of its own (guide.f.<id>, guide.f.<id>.text), or with a name the app already has
const own = (id: string, href?: string, name?: MsgKey, page?: string): Feature =>
  ({ id, ...(href !== undefined && { href }), ...(page && { page }), name: name ?? key(`guide.f.${id}`), text: key(`guide.f.${id}.text`) });
// a trainer as the Puzzles page names and describes it. Its keys are written out: a key built from the id would make
// scripts/route-keys.mjs ship every puzzles.* message with the Guide page.
const drill = (id: string, name: MsgKey, text: MsgKey, href = `/puzzles/${id}`): Feature => ({ id, href, name, text });

/** The six steps in order; a step's id is its anchor on the page (/guide#review). Step names and leads are
 *  guide.step.<id> and guide.step.<id>.text; a group's sub-head is guide.group.<id> (`main` has none). */
export const LOOP = [
  { id: 'games', groups: [{ id: 'main', features: [
    own('import', '/import', 'import.title'),
    own('games', '/games', 'games.title'),
    { id: 'sync', href: '/settings#account-h', name: 'account.title', text: 'account.lead' },
  ] }] },
  { id: 'review', groups: [{ id: 'main', features: [
    own('review', '/games', undefined, '/games/[id]'),
    { id: 'wall', href: '/wall', name: 'wall.title', text: 'wall.meta' },
    own('self', '/settings#prefs-h', 'self.start'),
    { id: 'patterns', href: '/profile/patterns', name: 'profile.patterns.title', text: 'profile.patterns.lead' },
    own('thinking', '/profile/thinking', 'profile.thinking.title'),
    { id: 'openings', href: '/profile/openings', name: 'profile.openings.title', text: 'profile.openings.lead' },
    { id: 'words', href: '/learn#glossary', name: 'footer.learn', text: 'learn.lead' },
  ] }] },
  { id: 'today', groups: [{ id: 'main', features: [
    own('session', '/', 'home.session.title'),
    own('plan', '/plan', 'plan.title'),
    { id: 'prep', href: '/prep', name: 'prep.title', text: 'prep.lead' },
    { id: 'overview', href: '/overview', name: 'nav.overview', text: 'overview.meta' },
  ] }] },
  { id: 'train', groups: [
    { id: 'main', features: [
      own('lessons', '/learn#lessons-h', 'learn.lessons.title'),
      own('puzzles', '/puzzles', 'puzzles.title'),
    ] },
    { id: 'tactics', features: [
      drill('targeted', 'puzzles.targeted', 'puzzles.targetedLine'),
      drill('rated', 'puzzles.rated', 'puzzles.ratedLine'),
      { id: 'theme', href: '/puzzles#theme', name: 'puzzles.byTheme', text: 'puzzles.themeLine' }, // the mode needs a theme: picked on the Puzzles page
      drill('critical', 'puzzles.critical', 'puzzles.criticalLine'),
      drill('threat', 'puzzles.threat', 'puzzles.threatLine'),
      drill('positional', 'puzzles.positional', 'puzzles.positionalLine'),
      drill('defence', 'puzzles.defence', 'puzzles.defenceLine'),
      drill('deep', 'puzzles.deep', 'puzzles.deepLine'),
      drill('judge', 'puzzles.judge', 'puzzles.judgeLine'),
      drill('compare', 'puzzles.compare', 'puzzles.compareLine'),
      drill('clock', 'puzzles.clock', 'puzzles.clockLine'),
      drill('cycle', 'puzzles.cycle', 'puzzles.cycleLine'),
      own('homework', '/homework', 'puzzles.homework'),
    ] },
    { id: 'openings', features: [
      { id: 'openingGuides', href: '/openings', name: 'openings.title', text: 'openings.lead' },
      { id: 'openingFind', href: '/openings/find', name: 'openings.find.title', text: 'openings.find.door' },
      { id: 'openingPlay', href: '/openings/play', name: 'nav.play', text: 'openings.play.lead' },
      drill('repertoire', 'puzzles.rep', 'puzzles.repLine'),
      { id: 'gaps', href: '/puzzles/repertoire/gaps', name: 'puzzles.gaps.title', text: 'puzzles.gapsLine' },
      own('repair'),
      { id: 'masters', href: '/masters', name: 'masters.title', text: 'masters.intro' },
      { id: 'guess', href: '/masters/guess', name: 'masters.guess.title', text: 'masters.guess.lead' },
    ] },
    { id: 'endgames', features: [
      drill('endgames', 'puzzles.endgames', 'puzzles.endgamesLine'),
      drill('playout', 'puzzles.playout', 'puzzles.playoutLine'),
    ] },
    { id: 'vision', features: [
      { id: 'memory', href: '/memory', name: 'memory.title', text: 'memory.intro' },
      { id: 'blindfold', href: '/blindfold', name: 'blindfold.title', text: 'blindfold.intro' },
      drill('streak', 'puzzles.runName.streak', 'puzzles.runLine.streak'),
      drill('storm', 'puzzles.runName.storm', 'puzzles.runLine.storm'),
      drill('race', 'puzzles.runName.race', 'puzzles.runLine.race'),
    ] },
  ] },
  { id: 'due', groups: [{ id: 'main', features: [
    { id: 'queue', href: '/due', name: 'due.title', text: 'due.meta' },
    drill('mistakes', 'puzzles.mistakes', 'puzzles.mistakesLine'),
    own('missed'),
    own('lessonCheck'),
    own('sure', undefined, 'due.sure'),
  ] }] },
  { id: 'check', groups: [{ id: 'main', features: [
    own('profile', '/profile', 'profile.title'),
    { id: 'season', href: '/profile#season-h', name: 'plan.season.title', text: 'home.train.seasons.text' },
    { id: 'repairs', href: '/puzzles/repertoire#fix-h', name: 'puzzles.rep.fix.title', text: 'puzzles.rep.fix.lead' },
    { id: 'report', href: '/report', name: 'report.title', text: 'report.meta' },
    own('share', '/profile#share-h', 'share.title'),
  ] }] },
] as const satisfies readonly { id: string; groups: readonly Group[] }[];

/** The folded questions; the answer (guide.q.<id>.text) links to `href`. */
export const QUESTIONS = [
  { id: 'spot', href: '/profile' },
  { id: 'due', href: '/due' },
  { id: 'keep', href: '/import' },
  { id: 'fixed', href: '/profile' },
  { id: 'where', href: '/settings' },
] as const;

export type StepId = (typeof LOOP)[number]['id'];
/** A step's place in the loop, from 1. */
export type StepNo = 1 | 2 | 3 | 4 | 5 | 6;
