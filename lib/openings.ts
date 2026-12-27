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

// Families by the moves that make them, named as Lichess names them: a file's label may be missing, a bare code or wrong.
// A line stands for its position: the same moves in another order are the same line (lineKey), and the longest one a game
// reaches names it. Only positions that settle the family are here; the rest keep the file's label.
const FAMILIES: Record<string, string> = {
  'Alekhine Defense': 'e4 Nf6',
  'Benko Gambit': 'd4 Nf6 c4 c5 d5 b5',
  'Benoni Defense': 'd4 c5, d4 Nf6 c4 c5',
  'Bird Opening': 'f4',
  "Bishop's Opening": 'e4 e5 Bc4',
  'Blackmar-Diemer Gambit': 'd4 d5 e4, d4 d5 Nc3 Nf6 e4',
  'Bogo-Indian Defense': 'd4 Nf6 c4 e6 Nf3 Bb4',
  'Budapest Defense': 'd4 Nf6 c4 e5',
  'Caro-Kann Defense': 'e4 c6, e4 c6 d4, e4 c6 d4 d5, e4 c6 c4 d5',
  'Catalan Opening': 'd4 Nf6 c4 e6 g3, d4 Nf6 c4 e6 g3 d5, d4 Nf6 c4 e6 Nf3 d5 g3',
  'Center Game': 'e4 e5 d4',
  'Danish Gambit': 'e4 e5 d4 exd4 c3',
  'Dutch Defense': 'd4 f5, d4 f5 c4',
  'Four Knights Game': 'e4 e5 Nf3 Nc6 Nc3 Nf6, e4 e5 Nf3 Nc6 Nc3 Nf6 Bc4, e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5',
  'French Defense': 'e4 e6, e4 e6 d4, e4 e6 d4 d5',
  'Grünfeld Defense': 'd4 Nf6 c4 g6 Nc3 d5',
  'Italian Game': 'e4 e5 Nf3 Nc6 Bc4, e4 e5 Nf3 Nc6 Bc4 Nf6, e4 e5 Nf3 Nc6 Bc4 Bc5, e4 e5 Nf3 Nc6 Bc4 d6',
  "King's Gambit": 'e4 e5 f4',
  "King's Indian Defense": 'd4 Nf6 c4 g6, d4 Nf6 c4 g6 Nc3 Bg7, d4 Nf6 c4 g6 Nf3 Bg7, d4 Nf6 c4 g6 Nc3 d6, d4 Nf6 c4 g6 Nf3 d6',
  'London System': 'd4 d5 Bf4, d4 Nf6 Bf4, d4 d5 Nf3 Nf6 Bf4, d4 d5 Nf3 e6 Bf4, d4 d5 Nf3 Nc6 Bf4, d4 d5 Nf3 c5 Bf4, d4 Nf6 Nf3 e6 Bf4, d4 Nf6 Nf3 g6 Bf4',
  'Modern Defense': 'e4 g6, e4 g6 d4, e4 g6 d4 d6',
  'Nimzo-Indian Defense': 'd4 Nf6 c4 e6 Nc3 Bb4, d4 Nf6 c4 e6 Nc3 Bb4 Nf3',
  'Nimzo-Larsen Attack': 'b3',
  'Nimzowitsch Defense': 'e4 Nc6',
  'Old Indian Defense': 'd4 Nf6 c4 d6',
  'Owen Defense': 'e4 b6',
  'Philidor Defense': 'e4 e5 Nf3 d6, e4 e5 Nf3 d6 d4',
  'Pirc Defense': 'e4 d6, e4 d6 d4, e4 d6 d4 Nf6 Nc3 g6',
  'Polish Opening': 'b4',
  'Ponziani Opening': 'e4 e5 Nf3 Nc6 c3',
  "Queen's Gambit": 'd4 d5 c4, d4 d5 Nf3 Nf6 c4',
  "Queen's Gambit Accepted": 'd4 d5 c4 dxc4, d4 d5 c4 dxc4 Nf3 Nf6',
  "Queen's Gambit Declined": 'd4 d5 c4 e6, d4 d5 c4 e6 Nf3, d4 d5 c4 e6 Nc3, d4 Nf6 c4 e6 Nf3 d5, d4 Nf6 c4 e6 Nc3 d5',
  "Queen's Indian Defense": 'd4 Nf6 c4 e6 Nf3 b6',
  'Russian Game': 'e4 e5 Nf3 Nf6',
  'Ruy Lopez': 'e4 e5 Nf3 Nc6 Bb5',
  'Scandinavian Defense': 'e4 d5',
  'Scotch Game': 'e4 e5 Nf3 Nc6 d4, e4 e5 Nf3 Nc6 d4 exd4',
  'Semi-Slav Defense': 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6',
  'Sicilian Defense': 'e4 c5, e4 c5 Nf3, e4 c5 d4, e4 c5 Nf3 e6 d4 cxd4',
  'Slav Defense': 'd4 d5 c4 c6, d4 d5 c4 c6 Nf3, d4 d5 c4 c6 Nf3 Nf6',
  'Tarrasch Defense': 'd4 d5 c4 e6 Nc3 c5',
  'Three Knights Opening': 'e4 e5 Nf3 Nc6 Nc3',
  'Trompowsky Attack': 'd4 Nf6 Bg5',
  'Vienna Game': 'e4 e5 Nc3',
};
// where nothing else names the game: too open to argue with a label
const FIRST: Record<string, string> = { "King's Pawn Game": 'e4 e5', "Queen's Pawn Game": 'd4 d5', 'Indian Defense': 'd4 Nf6', 'English Opening': 'c4', 'Zukertort Opening': 'Nf3' };
/** Each side's moves, in no order: this early on that is the position, whatever way it was reached. */
const lineKey = (sans: string[]) => [0, 1].map((side) => sans.filter((_, i) => i % 2 === side).sort().join(' ')).join('|');
const byLine = (families: Record<string, string>) => new Map(Object.entries(families).flatMap(([name, lines]) => lines.split(', ').map((l) => [lineKey(l.split(' ')), name] as const)));
const FAMILY_AT = byLine(FAMILIES), FIRST_AT = byLine(FIRST);
const NAMED_PLIES = Math.max(...Object.values(FAMILIES).flatMap((x) => x.split(', ').map((l) => l.split(' ').length)));

/** The game's first moves, read off its PGN without a board (lib/prep.ts openingPlies checks each one, at a cost a list of
 *  2000 games can't pay); none for a game from a set-up position. */
function firstSans(pgn: string): string[] {
  if (/^\[FEN\s/m.test(pgn)) return [];
  let text = pgn.replace(/^\[.*\]\s*$/gm, '').replace(/\{[^}]*\}|;.*$/gm, ' ');
  for (let prev = ''; prev !== text;) { prev = text; text = text.replace(/\([^()]*\)/g, ' '); } // variations, nested
  return text.split(/\s+/).map((s) => s.replace(/^\d+\.+/, '').replace(/[+#!?]+$/, '')).filter((s) => /^[a-hKQRBNO]/.test(s)).slice(0, NAMED_PLIES);
}
function named(sans: string[], at: Map<string, string>): string | undefined {
  for (let n = sans.length; n; n--) { const name = at.get(lineKey(sans.slice(0, n))); if (name) return name; }
}

/** The opening family by the moves played, else as the PGN names it ("Sicilian Defense: Najdorf" → "Sicilian Defense"), else
 *  its ECO code's, else the first moves. Worked out from the game each time, never stored. */
export function openingName(pgn: string, sans: string[]): string {
  const first = firstSans(pgn), played = named(first, FAMILY_AT);
  if (played) return played;
  const h = (k: string) => new RegExp(`\\[${k} "([^"]*)"\\]`).exec(pgn)?.[1]?.trim();
  const name = h('Opening')?.split(':')[0].trim();
  if (name && name !== '?') return name;
  const eco = h('ECO');
  if (eco && eco !== '?') return ecoFamily(eco) ?? eco;
  return named(first, FIRST_AT) ?? (sans.slice(0, 4).map((s, i) => (i % 2 ? s : `${i / 2 + 1}. ${s}`)).join(' ') || '?');
}

// The last ECO code of each opening family, in order, named as Lichess names the family. Lichess PGNs carry an
// [Opening] name and an ECO code, Chess.com PGNs only the code: the code is what both share.
// Used where the moves name no family (FAMILIES), so C44 is what is left of it without the Scotch and the Ponziani.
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
  ['C43', 'Russian Game'], ['C44', "King's Knight Opening"], ['C45', 'Scotch Game'], ['C49', 'Four Knights Game'], ['C59', 'Italian Game'], ['C99', 'Ruy Lopez'],
  ['D05', "Queen's Pawn Game"], ['D09', "Queen's Gambit Declined"], ['D19', 'Slav Defense'], ['D29', "Queen's Gambit Accepted"],
  ['D42', "Queen's Gambit Declined"], ['D49', 'Semi-Slav Defense'], ['D69', "Queen's Gambit Declined"], ['D79', 'Neo-Grünfeld Defense'],
  ['D99', 'Grünfeld Defense'],
  ['E00', 'Indian Defense'], ['E09', 'Catalan Opening'], ['E10', 'Indian Defense'], ['E11', 'Bogo-Indian Defense'],
  ['E19', "Queen's Indian Defense"], ['E59', 'Nimzo-Indian Defense'], ['E99', "King's Indian Defense"],
];

/** The family an ECO code belongs to ("B22" → "Sicilian Defense"); undefined for anything else. */
export const ecoFamily = (eco: string) => (/^[A-E]\d\d$/.test(eco) ? ECO_FAMILIES.find(([last]) => eco <= last)?.[1] : undefined);

/** The opening family by the moves, else from the ECO code, the same for a game from Lichess or Chess.com, else
 *  openingName: the key to compare your games and an opponent's by opening. */
export function openingFamily(pgn: string, sans: string[]): string {
  const eco = /\[ECO "([^"]*)"\]/.exec(pgn)?.[1]?.trim() ?? '';
  return named(firstSans(pgn), FAMILY_AT) ?? ecoFamily(eco) ?? openingName(pgn, sans);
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
