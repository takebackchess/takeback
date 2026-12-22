import { expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { buildRepertoire, dueLines } from './repertoire';
import type { GameRow, MoveRow } from '@/lib/types';
import type { RepLine } from './repertoire';

const game = (id: string, date: number, userColor: 'white' | 'black' = 'white') =>
  ({ id, date, userColor, pgn: '', importedAt: 0, analysis: 'done', result: '*' }) as unknown as GameRow;

// the game's moves as rows, with a win drop per ply and the engine's best move where given
function rows(gameId: string, sans: string[], drop: Record<number, number> = {}, best: Record<number, string> = {}): MoveRow[] {
  const c = new Chess();
  return sans.map((san, i) => {
    const fen = c.fen();
    const m = c.move(san);
    return { gameId, ply: i + 1, fen, san: m.san, uci: m.from + m.to, winBefore: 50, winAfter: 50 - (drop[i + 1] ?? 0), bestUci: best[i + 1] ?? m.from + m.to };
  });
}

it('takes the move you play most often in a position you reach twice or more', () => {
  const g = [game('a', 1), game('b', 2), game('c', 3)];
  const m = [...rows('a', ['e4', 'e5', 'Nf3']), ...rows('b', ['e4', 'c5', 'Nf3']), ...rows('c', ['e4', 'e5', 'Bc4'])];
  const lines = buildRepertoire(g, m);
  const first = lines.find((l) => l.path.length === 0)!;
  expect(first).toMatchObject({ san: 'e4', count: 3, reached: 3, weak: false, answer: 'e2e4' });
  // after 1. e4 e5 you played Nf3 once and Bc4 once: no repertoire move yet
  expect(lines.filter((l) => l.path.join(' ') === 'e4 e5')).toEqual([]);
});

it('a move that keeps losing win % is a hole, and its card asks for the engine move', () => {
  const g = [game('a', 1), game('b', 2)];
  const m = [...rows('a', ['f3'], { 1: 12 }, { 1: 'e2e4' }), ...rows('b', ['f3'], { 1: 12 }, { 1: 'e2e4' })];
  const [l] = buildRepertoire(g, m);
  expect(l).toMatchObject({ san: 'f3', weak: true, prefers: false, answer: 'e2e4' });
  expect(l.drop).toBe(12);
});

it('a small loss is no hole: the engine only prefers another move and the card keeps yours', () => {
  const g = [game('a', 1), game('b', 2)];
  const m = [...rows('a', ['f3'], { 1: 6 }, { 1: 'e2e4' }), ...rows('b', ['f3'], { 1: 6 }, { 1: 'e2e4' })];
  // the deeper row's best move wins
  m[1] = { ...m[1], bestUci: 'd2d4', depth: 20 };
  const [l] = buildRepertoire(g, m);
  expect(l).toMatchObject({ san: 'f3', weak: false, prefers: true, bestUci: 'd2d4', answer: 'f2f3' });
});

it('flags a deviation when your newest game here played something else, and only counts your side', () => {
  const g = [game('a', 1), game('b', 2), game('c', 3), game('d', 4, 'black'), game('e', 5, 'black')];
  const m = [...rows('a', ['d4']), ...rows('b', ['d4']), ...rows('c', ['c4']), ...rows('d', ['e4', 'c5']), ...rows('e', ['e4', 'c5'])];
  const lines = buildRepertoire(g, m);
  expect(lines.find((l) => l.color === 'white')!.deviation).toMatchObject({ gameId: 'c', san: 'c4' });
  const black = lines.filter((l) => l.color === 'black');
  expect(black.map((l) => l.san)).toEqual(['c5']);
});

it('due: never drilled, or the card has come due', () => {
  const g = [game('a', 1), game('b', 2)];
  const lines = buildRepertoire(g, [...rows('a', ['e4']), ...rows('b', ['e4'])]);
  const id = lines[0].id;
  expect(dueLines(lines, {}, 10)).toHaveLength(1);
  expect(dueLines(lines, { [id]: { due: 20 } as never }, 10)).toHaveLength(0);
  expect(dueLines(lines, { [id]: { due: 5 } as never }, 10)).toHaveLength(1);
});

it('lets at most 10 new lines in a day, reviews always', async () => {
  const { NEW_PER_DAY } = await import('@/lib/srs');
  const many = Array.from({ length: 15 }, (_, i) => ({ id: `l${i}` }) as never);
  expect(dueLines(many, {}, 1e12)).toHaveLength(NEW_PER_DAY);
  const now = new Date(2026, 10, 19, 12).getTime();
  const today = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`l${i}`, { due: now - 1, introducedAt: now - 1000 }]));
  // 4 introduced today, all due again: 4 reviews + 6 new
  expect(dueLines(many, today as never, now)).toHaveLength(4 + NEW_PER_DAY - 4);
});

it('writes one colour as a PGN game with sidelines and a comment on a hole', async () => {
  const { repertoirePgn } = await import('./repertoire');
  const g = [game('a', 1), game('b', 2), game('c', 3), game('d', 4)];
  const m = [...rows('a', ['e4', 'e5', 'Nf3']), ...rows('b', ['e4', 'e5', 'Nf3']), ...rows('c', ['e4', 'c5', 'f3'], { 3: 12 }, { 3: 'g1f3' }), ...rows('d', ['e4', 'c5', 'f3'], { 3: 12 }, { 3: 'g1f3' })];
  const pgn = repertoirePgn(buildRepertoire(g, m), 'white', 'Mine', (s) => `hole: you played ${s}`);
  expect(pgn).toContain('[Event "Mine"]');
  // holes sort first, so the line with the hole is the main line here
  expect(pgn).toContain('1. e4 c5 (1... e5 2. Nf3) 2. Nf3 {hole: you played f3} *');
});

it('a position reached once counts from a long game (classical, or a PGN with no clock), not from a blitz game', () => {
  const at = (g: GameRow) => buildRepertoire([g], rows(g.id, ['d4', 'd5', 'c4', 'e6', 'Nc3'])).map((l) => [l.san, l.count, l.reached]);
  const all = [['d4', 1, 1], ['c4', 1, 1], ['Nc3', 1, 1]];
  expect(at({ ...game('otb', 1), source: 'pgn' })).toEqual(all);
  expect(at({ ...game('cl', 1), source: 'lichess', speed: 'classical' })).toEqual(all);
  expect(at({ ...game('bz', 1), source: 'lichess', speed: 'blitz' })).toEqual([]);
  expect(at({ ...game('tc', 1), source: 'pgn', timeControl: '180+2' })).toEqual([]);
});

it('groups lines by colour and the opponent\'s first choice, the most played first, in move order', async () => {
  const { lineGroups } = await import('./repertoire');
  const l = (color: 'white' | 'black', path: string[], san: string, count = 1) => ({ id: path.join() + san, color, path, san, count }) as unknown as RepLine;
  const groups = lineGroups([
    l('white', ['e4', 'e5'], 'Nf3', 2), l('white', ['e4', 'c5', 'Nf3', 'd6'], 'd4', 3), l('white', ['e4', 'c5'], 'Nf3', 3),
    l('black', ['d4'], 'Nf6', 4), l('black', ['e4'], 'c5', 1), l('white', [], 'e4', 1),
  ]);
  expect(groups.map((g) => `${g.color} ${g.head.join(' ')} ${g.count}`)).toEqual(['white e4 c5 6', 'white e4 e5 2', 'white e4 1', 'black d4 4', 'black e4 1']);
  expect(groups[0].lines.map((x) => x.san)).toEqual(['Nf3', 'd4']);
});

it('a game against a bot is no repertoire: its positions count only once reached twice', () => {
  const bot = (id: string, date: number, event = 'Game against a bot') => ({ ...game(id, date), source: 'pgn', event }) as GameRow;
  const sans = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'g4'];
  expect(buildRepertoire([bot('a', 1)], rows('a', sans))).toEqual([]);
  expect(buildRepertoire([bot('a', 1, 'Партия с ботом')], rows('a', sans))).toEqual([]); // saved before the event had one name
  expect(buildRepertoire([bot('a', 1), bot('b', 2)], [...rows('a', sans), ...rows('b', sans)]).map((l) => l.count)).toEqual([2, 2, 2, 2]);
});

it('a move the engine marked as a mistake is never the answer', () => {
  const g = [game('a', 1), game('b', 2)];
  // no better move stored: there is nothing to ask for
  const none = ['a', 'b'].flatMap((id) => rows(id, ['f3'], { 1: 25 }).map((m) => ({ ...m, bestUci: undefined, cls: 'mistake' as const })));
  expect(buildRepertoire(g, none)).toEqual([]);
  // the deepest search decides, whatever shallower ones said: it marks the move, and the average of all would hide it
  const at = (id: string, drop: number, depth: number) => rows(id, ['f3'], { 1: drop }, { 1: 'e2e4' }).map((m) => ({ ...m, depth, cls: drop >= 20 ? 'mistake' as const : 'good' as const }));
  const three = [...g, game('c', 3)];
  expect(buildRepertoire(three, [...at('a', 25, 20), ...at('b', 1, 10), ...at('c', 1, 10)])[0]).toMatchObject({ weak: true, answer: 'e2e4', drop: 25 });
});

it('one old shallow mark does not overrule a main move tested deeper', () => {
  const ids = Array.from({ length: 20 }, (_, i) => `g${i}`);
  const m = ids.flatMap((id, i) => rows(id, ['e4'], { 1: i ? 1 : 25 }, { 1: 'd2d4' }).map((x) => ({ ...x, depth: i ? 20 : 10, cls: i ? 'good' as const : 'mistake' as const })));
  expect(buildRepertoire(ids.map((id, i) => game(id, i)), m)[0]).toMatchObject({ san: 'e4', weak: false, answer: 'e2e4', drop: 1 });
});
