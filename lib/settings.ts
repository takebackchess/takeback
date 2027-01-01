import { db } from '@/lib/db';
import { BOARDS, BOARD_KEY, COORDS_KEY, RETURNING_KEY, THEME_KEY } from '@/lib/theme';

export type Usernames = { lichess: string; chesscom: string };
export type Theme = 'system' | 'light' | 'dark';
export type BoardTheme = (typeof BOARDS)[number];
export type Level = 'new' | 'club' | 'strong';
export type Flag = 'tips' | 'jokes' | 'otto' | 'sound' | 'animation' | 'selfReview' | 'moveOn';
export const LEVELS: Level[] = ['new', 'club', 'strong'];

export const DEFAULT_DEPTH = 14;
export const STRONG_DEPTH = 18; // W27: the strong level's default, for a player who never chose a depth
export const MIN_DEPTH = 10;
export const MAX_DEPTH = 20;

const get = async (key: string) => (await db.settings.get(key))?.value;
const put = (key: string, value: unknown) => db.settings.put({ key, value }).then(() => undefined);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export const clampDepth = (v: unknown): number => {
  const n = typeof v === 'number' || typeof v === 'string' ? Math.round(Number(v)) : NaN;
  return Number.isFinite(n) ? Math.min(MAX_DEPTH, Math.max(MIN_DEPTH, n)) : DEFAULT_DEPTH;
};
/** The analysis depth: a stored choice as it is (clamped), else 18 at the strong level and 14 below (as getWeekTarget). */
export const getDepth = async () => {
  const v = await get('depth');
  return v === undefined ? ((await getLevel()) === 'strong' ? STRONG_DEPTH : DEFAULT_DEPTH) : clampDepth(v);
};
/** Whether the player chose a depth, rather than following the level's. */
export const depthChosen = async () => (await get('depth')) !== undefined;
export const setDepth = (v: unknown) => put('depth', clampDepth(v));

/** The review's live engine. `seconds` 0 searches to `depth`; otherwise it searches for that long. */
export type EngineSettings = { lines: number; depth: number; seconds: number; threads: number; hash: number; cloud: boolean };
export const ENGINE_DEFAULTS: EngineSettings = { lines: 3, depth: 22, seconds: 0, threads: 1, hash: 32, cloud: true };
export const HASH_MB = [16, 32, 64, 128, 256];
export const SECONDS = [0, 5, 10, 30, 60];
const int = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
export function clampEngine(v: unknown): EngineSettings {
  const o = (v ?? {}) as Partial<Record<keyof EngineSettings, unknown>>, d = ENGINE_DEFAULTS;
  return {
    lines: int(o.lines, 1, 5, d.lines),
    depth: int(o.depth, 10, 60, d.depth),
    seconds: SECONDS.includes(Number(o.seconds)) ? Number(o.seconds) : d.seconds,
    threads: int(o.threads, 1, 32, d.threads),
    hash: HASH_MB.includes(Number(o.hash)) ? Number(o.hash) : d.hash,
    cloud: typeof o.cloud === 'boolean' ? o.cloud : d.cloud,
  };
}
export const getEngine = async () => clampEngine(await get('engine'));
export const setEngine = (v: EngineSettings) => put('engine', clampEngine(v));

export async function getUsernames(): Promise<Usernames> {
  const v = (await get('usernames')) as Partial<Record<keyof Usernames, unknown>> | undefined;
  return { lichess: str(v?.lichess), chesscom: str(v?.chesscom) };
}
/** Your name in an exported PGN: a stored username, else "Player" (PGN headers aren't translated). */
export const pgnPlayerName = async () => { const u = await getUsernames(); return u.lichess || u.chesscom || 'Player'; };
/** Your names as they appear in PGN files, comma-separated: a PGN import then reads each game's colour from them. */
export const getPgnNames = async () => str(await get('pgnNames'));
export const setPgnNames = (v: string) => put('pgnNames', str(v));
export const setUsernames = (u: Usernames) => put('usernames', { lichess: str(u.lichess), chesscom: str(u.chesscom) });
/** One site's name, the other left as stored now: another tab may have changed it since this one read them. */
export const setUsername = (site: keyof Usernames, name: string) =>
  db.transaction('rw', db.settings, async () => setUsernames({ ...(await getUsernames()), [site]: name }));
/** After Sign in with Lichess or a first import: that name becomes the site's username, unless one was already set. Returns the name in use. */
export async function adoptLichessName(name: string, site: keyof Usernames = 'lichess'): Promise<string> {
  const u = await getUsernames();
  if (!u[site] && str(name)) await setUsernames({ ...u, [site]: name });
  return u[site] || str(name);
}

const isTheme = (v: unknown): v is Theme => v === 'system' || v === 'light' || v === 'dark';
export const getTheme = async (): Promise<Theme> => {
  const v = await get('theme');
  return isTheme(v) ? v : 'system';
};

/** Sets data-theme on <html> (none for system) and mirrors it to localStorage for the next load. */
export function applyTheme(t: Theme) {
  if (t === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  try {
    if (t === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, t);
  } catch {} // private mode: the theme still applies until reload
}
export async function setTheme(t: Theme) {
  applyTheme(t);
  await put('theme', t);
}

/** Sets (or, for the default, removes) a data attribute on <html> and its localStorage mirror. */
function mirror(attr: 'board' | 'coords', key: string, v: string | undefined) {
  if (v === undefined) delete document.documentElement.dataset[attr];
  else document.documentElement.dataset[attr] = v;
  try {
    if (v === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, v);
  } catch {} // private mode: applies until reload
}

/** The board colours; book (the default) when unset or invalid. */
export const clampBoard = (v: unknown): BoardTheme => (BOARDS.includes(v as BoardTheme) ? (v as BoardTheme) : 'book');
export const getBoard = async () => clampBoard(await get('board'));
export const applyBoard = (b: BoardTheme) => mirror('board', BOARD_KEY, b === 'book' ? undefined : b);
export async function setBoard(b: BoardTheme) {
  const v = clampBoard(b);
  applyBoard(v);
  await put('board', v);
}
/** Board coordinates show unless explicitly switched off. */
export const getCoords = async () => (await get('coords')) !== false;
export const applyCoords = (on: boolean) => mirror('coords', COORDS_KEY, on ? undefined : 'off');
export async function setCoords(on: boolean) {
  applyCoords(on !== false);
  await put('coords', on !== false);
}

const isLevel = (v: unknown): v is Level => LEVELS.includes(v as Level);
/** The player's level; club (the default design) when unset or invalid. */
export const getLevel = async (): Promise<Level> => {
  const v = await get('level');
  return isLevel(v) ? v : 'club';
};
/** `guessed`: taken from what the landing page showed, not picked, so the first import may still set it from your ratings. */
export const setLevel = (l: Level, guessed = false) =>
  db.settings.bulkPut([{ key: 'level', value: isLevel(l) ? l : 'club' }, { key: 'levelGuessed', value: guessed }]).then(() => undefined);
/** Whether a level was ever stored (picked, restored or set from imported games); unset reads as club but wasn't chosen. */
export const levelChosen = async () => isLevel(await get('level')) && (await get('levelGuessed')) !== true;
/** Coach tips, jokes, Otto the mascot, move sounds and move animation are on unless explicitly switched off. */
// selfReview asks before every new game and moveOn (puzzles: next puzzle after three wrong tries) skips the
// solution, so both are off until turned on; the others are on until turned off. Jokes start off at the strong level.
export async function getFlag(k: Flag): Promise<boolean> {
  const v = await get(k);
  if (k === 'selfReview' || k === 'moveOn') return v === true;
  if (k === 'jokes' && typeof v !== 'boolean') return (await getLevel()) !== 'strong';
  return v !== false;
}
// Puzzles in calculation mode: the board stays on the start position while you play the line by typing.
export const getCalc = async () => (await get('calc')) === true;
export const setCalc = (on: boolean) => put('calc', on === true);
// In calculation mode: list two to four candidate moves before the line (lib/puzzles/candidates.ts).
export const getCands = async () => (await get('cands')) === true;
export const setCands = (on: boolean) => put('cands', on === true);
// The first-week list on Today (components/guide/FirstWeek.tsx): "Hide this list" puts it away for good.
export const getWeekHidden = async () => (await get('firstWeekHidden')) === true;
export const hideWeek = () => put('firstWeekHidden', true);
/** Lichess puzzles: the fewest of your own moves in a line. Unset: any for "new" and for fork puzzles, else 2+. */
export type LineLength = 'any' | '2' | '3';
export const LINE_LENGTHS: LineLength[] = ['any', '2', '3'];
export const getLineLength = async (theme?: string): Promise<LineLength> => {
  const v = await get('lineLength');
  if (LINE_LENGTHS.includes(v as LineLength)) return v as LineLength;
  return theme === 'fork' || (await getLevel()) === 'new' ? 'any' : '2';
};
export const setLineLength = (v: LineLength) => put('lineLength', LINE_LENGTHS.includes(v) ? v : 'any');

export const SELF_SINCE_KEY = 'selfReviewSince';
// Switching self-review on dates it: games imported from then on wait for your own review (lib/review/self.ts).
export const setFlag = (k: Flag, v: boolean) =>
  Promise.all([put(k, v === true), k === 'selfReview' && v === true && put(SELF_SINCE_KEY, Date.now())]).then(() => undefined);

/** Training sessions a week the player aims for (lib/plan/week.ts). Unset or invalid: 3 at the strong level (V18: a
 *  classical player's evenings, a game and its review among them), else 5; a stored choice is kept as it is. */
export const WEEK_TARGETS = [3, 4, 5, 6, 7] as const;
export type WeekTarget = (typeof WEEK_TARGETS)[number];
const isWeekTarget = (v: unknown): v is WeekTarget => WEEK_TARGETS.includes(v as WeekTarget);
export const clampWeekTarget = (v: unknown): WeekTarget => (isWeekTarget(v) ? v : 5);
export const getWeekTarget = async (): Promise<WeekTarget> => {
  const v = await get('weekTarget');
  return isWeekTarget(v) ? v : (await getLevel()) === 'strong' ? 3 : 5;
};
export const setWeekTarget = (v: WeekTarget) => put('weekTarget', clampWeekTarget(v));
/** V18: the weekdays the player trains, ISO numbered (1 Monday … 7 Sunday), sorted; none picked: [] (the plan's own
 *  rhythm, lib/plan/drills.ts deepDays). The row may come from sync: anything else in it is dropped. */
export const clampTrainingDays = (v: unknown): number[] => (Array.isArray(v) ? [1, 2, 3, 4, 5, 6, 7].filter((d) => v.includes(d)) : []);
export const getTrainingDays = async () => clampTrainingDays(await get('trainingDays'));
export const setTrainingDays = (v: number[]) => put('trainingDays', clampTrainingDays(v));
/** Minutes a session lasts, by the clock (lib/plan/run.ts); 15 when unset, and the 90 there once was is 60. */
export const BUDGETS = [5, 15, 30, 45, 60] as const;
export type Budget = (typeof BUDGETS)[number];
export const clampBudget = (v: unknown): Budget => (BUDGETS.includes(v as Budget) ? (v as Budget) : v === 90 ? 60 : 15);
export const getBudget = async () => clampBudget(await get('budget'));
export const setBudget = (v: Budget) => put('budget', clampBudget(v));

/** Game speeds, as the importers' `speed` maps onto them (see statSpeed). */
export const SPEEDS = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence'] as const;
export type Speed = (typeof SPEEDS)[number];
// correspondence is often played with engine help: out of tagging and stats until the player ticks it (a stored choice stays)
export const DEFAULT_STAT_SPEEDS: Speed[] = ['blitz', 'rapid', 'classical'];
/** Lichess `speed` / Chess.com `time_class` to a Speed; undefined (PGN upload, unknown) is always counted. */
export const statSpeed = (s?: string): Speed | undefined =>
  s === 'ultraBullet' ? 'bullet' : s === 'daily' ? 'correspondence' : SPEEDS.find((x) => x === s);
export const clampSpeeds = (v: unknown): Speed[] => (Array.isArray(v) ? SPEEDS.filter((s) => v.includes(s)) : DEFAULT_STAT_SPEEDS);
/** Before correspondence was left out: what a player who never chose had counted. */
export const OLD_STAT_SPEEDS: Speed[] = [...DEFAULT_STAT_SPEEDS, 'correspondence'];
/** The speeds counted in stats (profile, plan, seasons, drill targets). Never chosen: decided and stored on the first
 *  read (PrefsProvider reads it on every page load), so a database that already has games keeps counting
 *  correspondence as before, and only a fresh one starts without it. */
export async function getStatSpeeds(): Promise<Speed[]> {
  const v = await get('statSpeeds');
  if (v !== undefined) return clampSpeeds(v);
  const speeds = (await db.games.count()) > 0 ? OLD_STAT_SPEEDS : DEFAULT_STAT_SPEEDS;
  await put('statSpeeds', speeds);
  return speeds;
}
export const setStatSpeeds = (v: Speed[]) => put('statSpeeds', clampSpeeds(v));
/** One speed ticked or not, the others as stored now (another tab may have changed them). Returns the speeds counted. */
export const setStatSpeed = (s: Speed, on: boolean): Promise<Speed[]> =>
  db.transaction('rw', db.settings, db.games, async () => {
    const now = await getStatSpeeds(), next = SPEEDS.filter((x) => (x === s ? on : now.includes(x)));
    await setStatSpeeds(next);
    return next;
  });

/** Otto's week was skipped: the front page is Today from then on. /otto still has it. */
export const ottoSkipped = async () => (await get('ottoSkipped')) === true;
export async function skipOtto() {
  await put('ottoSkipped', true);
  try { localStorage.setItem(RETURNING_KEY, '1'); } catch { /* storage blocked: Otto shows for a moment */ }
}
