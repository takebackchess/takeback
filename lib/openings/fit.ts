// What suits the player, from their analysed games (/openings/find): the opening played most in each role, and whether
// open or locked centres go better for them than other positions.
import { phaseOf } from '@/lib/analysis/motifs';
import { LEAD_GAMES, openingStats, type OpeningRow } from '@/lib/openings';
import { after, guide, guideFor, type GuideId } from '@/lib/openings/guides';
import type { GameRow, MoveRow } from '@/lib/types';

export type Centre = 'open' | 'locked';
export const CENTRES: readonly Centre[] = ['open', 'locked'];

/** Open: no pawn on the d or the e file. Locked: two or more pairs of pawns stand head to head on the c to f files. */
export function centreOf(fen: string): Centre | null {
  const board = fen.split(' ')[0].split('/').map((row) => row.replace(/\d/g, (n) => '.'.repeat(Number(n)))); // from the 8th rank down
  const file = (f: number) => board.map((row) => row[f]);
  if ([3, 4].some((f) => !file(f).some((p) => p === 'p' || p === 'P'))) return 'open';
  const pairs = [2, 3, 4, 5].reduce((n, f) => n + file(f).filter((p, r, all) => p === 'p' && all[r + 1] === 'P').length, 0);
  return pairs >= 2 ? 'locked' : null;
}
/** The centre a guide's main line ends in. */
export const guideCentre = (id: GuideId) => centreOf(after(guide(id)!.line).fen);

export const FROM_PLY = 16; // before it the centre is still being made (lib/structures.ts)
const MIN_MOVES = 4; // moves of each side in a game, for its rate to count
export const MIN_GAMES = 15; // games on each side of a comparison
const Z = 2.3; // two centres are looked at, each both ways: at 2, one player in ten was told something that was only chance
const BAD = new Set(['mistake', 'blunder', 'missedWin']);

type Count = { mine: number; myBad: number; theirs: number; theirBad: number };
/** `games`: with this centre; under 'few', how many of the MIN_GAMES needed there are. `verdict`: 'few' without enough games, 'even' when the difference may be chance. The rates are mistakes per move. */
export type CentreFit = { centre: Centre; verdict: 'better' | 'worse' | 'even' | 'few'; games: number; mine: number; theirs: number; elseMine: number; elseTheirs: number };

const edge = (c: Count) => c.theirBad / c.theirs - c.myBad / c.mine;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const spread = (xs: number[]) => { const m = mean(xs); return xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) / xs.length; };

/** Everyone errs more in some positions, so the opponents in the same games are the yardstick: how much less often than
 *  them you go wrong with this centre, against how much less often in every other position. One figure a game. */
export function centreFits(games: Pick<GameRow, 'id' | 'userColor'>[], moves: MoveRow[]): CentreFit[] {
  const me = new Map(games.map((g) => [g.id, g.userColor[0]]));
  const by = new Map<string, Record<Centre | 'none', Count>>();
  const zero = (): Count => ({ mine: 0, myBad: 0, theirs: 0, theirBad: 0 });
  for (const m of moves) {
    const side = me.get(m.gameId);
    if (!side || !m.cls || m.ply <= FROM_PLY || phaseOf(m.fen) === 'endgame') continue;
    const g = by.get(m.gameId) ?? by.set(m.gameId, { open: zero(), locked: zero(), none: zero() }).get(m.gameId)!;
    const c = g[centreOf(m.fen) ?? 'none'], bad = Number(BAD.has(m.cls));
    if (m.fen.split(' ')[1] === side) { c.mine++; c.myBad += bad; } else { c.theirs++; c.theirBad += bad; }
  }
  const sum = (cs: Count[]) => cs.reduce((a, c) => ({ mine: a.mine + c.mine, myBad: a.myBad + c.myBad, theirs: a.theirs + c.theirs, theirBad: a.theirBad + c.theirBad }), zero());
  const enough = (c: Count) => c.mine >= MIN_MOVES && c.theirs >= MIN_MOVES;
  return CENTRES.map((centre) => {
    const here = [...by.values()].map((g) => g[centre]).filter(enough);
    const other = [...by.values()].map((g) => sum([g.none, g[centre === 'open' ? 'locked' : 'open']])).filter(enough);
    const a = sum(here), b = sum(other);
    const out = { centre, games: here.length, mine: a.myBad / a.mine || 0, theirs: a.theirBad / a.theirs || 0, elseMine: b.myBad / b.mine || 0, elseTheirs: b.theirBad / b.theirs || 0 };
    if (here.length < MIN_GAMES || other.length < MIN_GAMES) return { ...out, games: Math.min(here.length, other.length), verdict: 'few' };
    const x = here.map(edge), y = other.map(edge), z = (mean(x) - mean(y)) / (Math.sqrt(spread(x) + spread(y)) || Infinity);
    return { ...out, verdict: z >= Z ? 'better' : z <= -Z ? 'worse' : 'even' };
  });
}

export type Role = 'w' | 'e4' | 'd4'; // White; Black against 1.e4; Black against 1.d4
export const ROLES: readonly Role[] = ['w', 'e4', 'd4'];
const FIRST = /(?:^|\s)1\.\s*(e4|d4)\b/;
/** The part of a repertoire a game belongs to; none for Black against another first move, or from a set-up position. */
export function roleOf(g: Pick<GameRow, 'userColor' | 'pgn'>): Role | undefined {
  if (/^\[FEN\s/m.test(g.pgn)) return undefined;
  return g.userColor === 'white' ? 'w' : (FIRST.exec(g.pgn.replace(/^\[.*\]\s*$/gm, ''))?.[1] as Role | undefined);
}

// What to try when a centre stands out. fit.test.ts holds each to the centre its line ends in.
export const TRY: Record<Role, { centre: Centre; better: GuideId; worse: GuideId }> = {
  w: { centre: 'open', better: 'scotch', worse: 'london' },
  e4: { centre: 'locked', better: 'french', worse: 'caro-kann' },
  d4: { centre: 'locked', better: 'kings-indian', worse: 'slav' },
};
/** `now`: the opening played most in the role; `advice` on it; `next`: a guide the centres point to, unless it is played already. */
export type RoleFit = { role: Role; now?: OpeningRow; advice: 'keep' | 'work' | 'few'; next?: GuideId };

export function roleFits(games: GameRow[], moves: MoveRow[], centres: CentreFit[]): RoleFit[] {
  return ROLES.map((role) => {
    const mine = games.filter((g) => roleOf(g) === role), ids = new Set(mine.map((g) => g.id));
    const now = openingStats(mine, moves.filter((m) => ids.has(m.gameId))).find((r) => r.name !== '?');
    const { centre, better, worse } = TRY[role], verdict = centres.find((c) => c.centre === centre)?.verdict;
    const next = verdict === 'better' ? better : verdict === 'worse' ? worse : undefined;
    return {
      role, now, advice: !now || now.games < LEAD_GAMES ? 'few' : now.needsWork ? 'work' : 'keep',
      ...(next && !(now && guideFor(now.name)?.id === next) && { next }),
    };
  });
}
