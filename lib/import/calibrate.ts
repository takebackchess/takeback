import { db } from '@/lib/db';
import { levelChosen, setLevel, type Level } from '@/lib/settings';
import { ratingProvisional, saveRating, type PuzzleRating } from '@/lib/puzzles/rating';
import type { GameRow } from '@/lib/types';

export type Calibration = { level: Level; rating: number };

const RECENT = 20; // your newest games that carry a rating
export const CALIBRATED_KEY = 'calibrated'; // what it set, once it set a level: it never runs again
// [new below, club below]; Chess.com ratings run about 200 lower at this level. PGN Elo uses the Lichess/FIDE-like
// pair: approximate, as Elo from an event or a federation is.
const CUTS: Record<GameRow['source'], [number, number]> = { lichess: [1200, 1800], pgn: [1200, 1800], chesscom: [1000, 1600] };
export const levelFor = (rating: number, source: GameRow['source'] = 'lichess'): Level => {
  const [n, c] = CUTS[source];
  return rating < n ? 'new' : rating < c ? 'club' : 'strong';
};

/**
 * Whether the next import may set the level: none was chosen, none was set from games before, no Lichess or Chess.com
 * game is stored, and no PGN game carries an Elo yet. Site games always come with a rating, so any stored one means
 * this import isn't the first with ratings, or the games predate stored ratings (a long-time user on the default,
 * who must not be switched). Only PGN games without Elo leave the next import its chance. Asked before the import
 * is stored. A bare `true` flag is from older versions, which wrote it even when no game had a rating: it doesn't count.
 */
export async function mayCalibrate(): Promise<boolean> {
  const flag = (await db.settings.get(CALIBRATED_KEY))?.value;
  if ((flag && flag !== true) || (await levelChosen())) return false;
  if (await db.games.where('source').anyOf('lichess', 'chesscom').count()) return false; // index only
  return !(await db.games.where('source').equals('pgn').filter((g) => !!g.rating).first()); // stops at the first hit
}

/**
 * After the first import with ratings (`may`: mayCalibrate() before it): set the level from the median of your
 * recent game ratings, and the puzzle rating with it while it is only a guess. Returns what it set, or
 * nothing when it left things alone (no game has a rating yet: the next import tries again).
 */
export async function calibrate(may: boolean): Promise<Calibration | undefined> {
  if (!may) return;
  const games = await db.games.orderBy('date').reverse().filter((g) => !!g.rating).limit(RECENT).toArray();
  if (!games.length) return;
  const rs = games.map((g) => g.rating!).sort((a, b) => a - b), mid = rs.length >> 1;
  const rating = Math.round(rs.length % 2 ? rs[mid] : (rs[mid - 1] + rs[mid]) / 2);
  // one import is one site; should two land together, the site with more of these games sets the cuts
  const n = (s: GameRow['source']) => games.filter((g) => g.source === s).length;
  const source = (['lichess', 'chesscom', 'pgn'] as const).reduce((a, b) => (n(b) > n(a) ? b : a));
  const level = levelFor(rating, source);
  // A settled puzzle rating stays. A provisional one began at a guess, 300 for someone new: your games know better, but
  // take nothing you earned (362). `n` stays: it counts the puzzles played, and decides between two devices (lib/sync.ts).
  const old = (await db.settings.get('puzzleRating'))?.value as PuzzleRating | undefined;
  if (!old || (ratingProvisional(old.n) && old.rating < rating)) await saveRating({ rating, n: old?.n ?? 0 });
  await setLevel(level);
  await db.settings.put({ key: CALIBRATED_KEY, value: { level, rating } });
  return { level, rating };
}
