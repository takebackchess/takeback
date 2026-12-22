import { winPct } from '@/lib/analysis/classify';
import type { GameRow, MoveRow } from '@/lib/types';

/** Moves 1-12 for each side: where opening preparation decides the position. */
export const OPENING_PLIES = 24;
/** From this many games an opening can lead the list or be said to need work. */
export const LEAD_GAMES = 5;
const BAD = new Set(['inaccuracy', 'mistake', 'blunder', 'missedWin']);

export type OpeningRow = {
  name: string;
  color: 'white' | 'black';
  games: number;
  /** Points per game for you, 0-1. */
  score: number;
  /** Your inaccuracies, mistakes and blunders in moves 1-12, per game. */
  slips: number;
  /** Your average winning chances (0-100) after move 12, from the engine; undefined without evaluations. */
  after?: number;
  /** The game and ply of your earliest opening slip, to review first. */
  first?: { gameId: string; ply: number };
  needsWork: boolean;
};

/** The opening family from the PGN headers ("Sicilian Defense: Najdorf" → "Sicilian Defense"), else ECO, else the first moves. */
export function openingName(pgn: string, sans: string[]): string {
  const h = (k: string) => new RegExp(`\\[${k} "([^"]*)"\\]`).exec(pgn)?.[1]?.trim();
  const name = h('Opening')?.split(':')[0].trim();
  if (name && name !== '?') return name;
  const eco = h('ECO');
  if (eco && eco !== '?') return eco;
  return sans.slice(0, 4).map((s, i) => (i % 2 ? s : `${i / 2 + 1}. ${s}`)).join(' ') || '?';
}

// The last ECO code of each opening family, in order, named as Lichess names the family. Lichess PGNs carry an
// [Opening] name and an ECO code, Chess.com PGNs only the code: the code is what both share.
// shortcut: ranges, not positions, so B00's sidelines are one "King's Pawn Game"; upgrade to a move-keyed book if that matters
const ECO_FAMILIES: [string, string][] = [
  ['A00', 'Uncommon Opening'], ['A01', 'Nimzo-Larsen Attack'], ['A03', 'Bird Opening'], ['A06', 'Zukertort Opening'],
  ['A08', "King's Indian Attack"], ['A09', 'Réti Opening'], ['A39', 'English Opening'], ['A41', "Queen's Pawn Game"],
  ['A42', 'Modern Defense'], ['A44', 'Benoni Defense'], ['A46', 'Indian Defense'], ['A47', "Queen's Indian Defense"],
  ['A50', 'Indian Defense'], ['A52', 'Budapest Defense'], ['A55', 'Old Indian Defense'], ['A56', 'Benoni Defense'],
  ['A59', 'Benko Gambit'], ['A79', 'Benoni Defense'], ['A99', 'Dutch Defense'],
  ['B00', "King's Pawn Game"], ['B01', 'Scandinavian Defense'], ['B05', 'Alekhine Defense'], ['B06', 'Modern Defense'],
  ['B09', 'Pirc Defense'], ['B19', 'Caro-Kann Defense'], ['B99', 'Sicilian Defense'],
  ['C19', 'French Defense'], ['C20', "King's Pawn Game"], ['C22', 'Center Game'], ['C24', "Bishop's Opening"],
  ['C29', 'Vienna Game'], ['C39', "King's Gambit"], ['C40', "King's Knight Opening"], ['C41', 'Philidor Defense'],
  ['C43', 'Russian Game'], ['C45', 'Scotch Game'], ['C49', 'Four Knights Game'], ['C59', 'Italian Game'], ['C99', 'Ruy Lopez'],
  ['D05', "Queen's Pawn Game"], ['D09', "Queen's Gambit Declined"], ['D19', 'Slav Defense'], ['D29', "Queen's Gambit Accepted"],
  ['D42', "Queen's Gambit Declined"], ['D49', 'Semi-Slav Defense'], ['D69', "Queen's Gambit Declined"], ['D79', 'Neo-Grünfeld Defense'],
  ['D99', 'Grünfeld Defense'],
  ['E00', 'Indian Defense'], ['E09', 'Catalan Opening'], ['E10', 'Indian Defense'], ['E11', 'Bogo-Indian Defense'],
  ['E19', "Queen's Indian Defense"], ['E59', 'Nimzo-Indian Defense'], ['E99', "King's Indian Defense"],
];

/** The family an ECO code belongs to ("B22" → "Sicilian Defense"); undefined for anything else. */
export const ecoFamily = (eco: string) => (/^[A-E]\d\d$/.test(eco) ? ECO_FAMILIES.find(([last]) => eco <= last)?.[1] : undefined);

/** The opening family from the ECO code, the same for a game from Lichess or Chess.com, else openingName: the key to
 *  compare your games and an opponent's by opening. */
export function openingFamily(pgn: string, sans: string[]): string {
  const eco = /\[ECO "([^"]*)"\]/.exec(pgn)?.[1]?.trim() ?? '';
  return ecoFamily(eco) ?? openingName(pgn, sans);
}

/** Your points in a game, 0-1. */
export const points = (g: GameRow) => (g.result === '1/2-1/2' ? 0.5 : g.result === (g.userColor === 'white' ? '1-0' : '0-1') ? 1 : 0);

/** One row per opening and colour, most played first. `moves` needs at least the first OPENING_PLIES plies of each game. */
export function openingStats(games: GameRow[], moves: MoveRow[]): OpeningRow[] {
  const byGame = new Map<string, MoveRow[]>();
  for (const m of moves) if (m.ply <= OPENING_PLIES) (byGame.get(m.gameId) ?? byGame.set(m.gameId, []).get(m.gameId)!).push(m);
  const groups = new Map<string, { name: string; color: GameRow['userColor']; games: number; pts: number; slips: number; after: number[]; first?: OpeningRow['first'] }>();
  for (const g of games) {
    if (g.result === '*') continue;
    const ms = (byGame.get(g.id) ?? []).sort((a, b) => a.ply - b.ply);
    const name = openingName(g.pgn, ms.map((m) => m.san));
    const key = `${g.userColor} ${name}`;
    const row = groups.get(key) ?? groups.set(key, { name, color: g.userColor, games: 0, pts: 0, slips: 0, after: [] }).get(key)!;
    row.games++;
    row.pts += points(g);
    const mine = ms.filter((m) => m.fen.split(' ')[1] === g.userColor[0]);
    const slips = mine.filter((m) => m.cls && BAD.has(m.cls));
    row.slips += slips.length;
    if (slips[0] && !row.first) row.first = { gameId: g.id, ply: slips[0].ply };
    const last = ms.at(-1);
    if (last?.score && last.ply === OPENING_PLIES) {
      const w = winPct(last.score);
      row.after.push(g.userColor === 'white' ? w : 100 - w);
    }
  }
  return [...groups.values()]
    .map(({ pts, after, slips, ...r }) => {
      const avg = after.length ? after.reduce((a, b) => a + b, 0) / after.length : undefined;
      const perGame = slips / r.games;
      return { ...r, score: pts / r.games, slips: perGame, after: avg, needsWork: r.games >= LEAD_GAMES && (perGame >= 1 || (avg !== undefined && avg < 40)) };
    })
    .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
}

const lost = (r: OpeningRow) => r.games * (1 - r.score);
/** The openings that cost you the most points first; those from too few games to lead after the rest. */
export const byPointsLost = (rows: OpeningRow[]) =>
  [...rows].sort((a, b) => Number(a.games < LEAD_GAMES) - Number(b.games < LEAD_GAMES) || lost(b) - lost(a) || b.slips * b.games - a.slips * a.games);

/** How deep a move still counts as opening repertoire. Here, not in openings/repertoire.ts, so the analysis queue
 *  (on every page through Nav) does not pull that module and ts-fsrs into every page. */
export const REP_PLIES = 16; // through move 8
