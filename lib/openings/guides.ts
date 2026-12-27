// The opening guides: their lines (content/openings/lines.json, one for all languages) and their words
// (content/openings/<locale>/<id>.json, loaded on demand). scripts/check-openings.mjs checks the lines with Stockfish.
import { Chess, DEFAULT_POSITION } from 'chess.js';
import type { Locale } from '@/lib/i18n/config';
import { VALUE } from '@/lib/analysis/motifs';
import { ecoFamily } from '@/lib/openings';
import lines from '../../content/openings/lines.json';
import basics from '../../content/openings/basics.json';

export type GuideId = keyof typeof lines;
export type Mark = { from: string; to: string }; // from = to rings the square
export type Trap = { id: string; line: string[]; /** the ply (from 1) of the mistake */ bad: number; /** the capture loses nothing, it just wins nothing */ even?: boolean };
export type Guide = {
  id: GuideId; side: 'w' | 'b'; eco: string; families: string[];
  line: string[]; marks: Mark[][]; /** plies on the board when a game starts from the opening */ start: number; traps: Trap[];
};
export type Idea = [idea: string, why: string];
export type GuideText = {
  name: string; suits: string; moves: Idea[]; plans: { w: string[]; b: string[] };
  traps: Record<string, { title: string; text: string; fix: string }>;
};
export type BasicsText = { name: string; suits: string; steps: Record<string, { title: string; text: string; ask: string; good: string; hint: string }> };

const marksOf = (s = ''): Mark[] => s.split(',').filter(Boolean).map((m) => ({ from: m.slice(0, 2), to: m.slice(2) }));
export const sans = (s: string) => s.split(' ').filter(Boolean);

export const GUIDES: Guide[] = Object.entries(lines).map(([id, g]) => {
  const plies = sans(g.line).map((x) => x.split(':'));
  return {
    id: id as GuideId, side: g.side as 'w' | 'b', eco: g.eco, families: g.families, start: g.start,
    line: plies.map(([san]) => san), marks: plies.map(([, m]) => marksOf(m)),
    traps: Object.entries(g.traps).map(([k, t]) => ({ ...t, id: k, line: sans(t.line) })),
  };
});
export const BASICS = Object.entries(basics).map(([id, b]) => ({ id, line: sans(b.line), accept: b.accept, minor: 'minor' in b, marks: marksOf(b.marks) }));

/** An answer to a basics step. A step that asks for a knight or a bishop (`minor`) takes every one that leaves its first
 *  square, unless the piece is lost where it lands; the other steps take the moves they list. */
export function judgeBasics(b: Pick<(typeof BASICS)[number], 'line' | 'accept' | 'minor'>, san: string): 'right' | 'loses' | 'other' {
  if (b.accept.includes(san)) return 'right';
  if (!b.minor) return 'other';
  const c = new Chess(after(b.line).fen), m = c.move(san), first = new Chess(DEFAULT_POSITION).get(m.from);
  if (!'nb'.includes(m.piece) || first?.type !== m.piece || first.color !== m.color) return 'other';
  const loses = c.moves({ verbose: true }).filter((x) => x.to === m.to).some((x) => {
    const back = new Chess(x.after).moves({ verbose: true }).some((y) => y.to === m.to);
    return VALUE[m.piece] > (back ? VALUE[x.piece] : 0);
  });
  return loses ? 'loses' : 'right';
}

export const guide = (id: string | null | undefined): Guide | undefined => GUIDES.find((g) => g.id === id);

/** The guide to an opening as the app names it (lib/openings openingName): a family, or the ECO code of a game without one. */
export const guideFor = (name: string): Guide | undefined => {
  const family = ecoFamily(name) ?? name;
  return GUIDES.find((g) => g.families.includes(family));
};

export const loadGuide = (locale: Locale, id: GuideId): Promise<GuideText> =>
  import(`../../content/openings/${locale}/${id}.json`).then((m) => m.default as GuideText);
export const loadBasics = (locale: Locale): Promise<BasicsText> =>
  import(`../../content/openings/${locale}/basics.json`).then((m) => m.default as BasicsText);

export type Position = { fen: string; lastMove?: [string, string] };
/** The position after the first `n` moves of a line, and the move that led to it. */
export function after(line: string[], n = line.length): Position {
  const c = new Chess();
  let last;
  for (const san of line.slice(0, n)) last = c.move(san);
  return { fen: c.fen(), ...(last && { lastMove: [last.from, last.to] as [string, string] }) };
}
/** "3. Bc4", "3... Bc5": the move at ply `i` (from 0) with its number. */
export const numbered = (line: string[], i: number) => `${Math.floor(i / 2) + 1}.${i % 2 ? '..' : ''} ${line[i]}`;
