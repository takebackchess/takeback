import { Chess, type Move, type Square } from 'chess.js';
import type { MsgKey, Vars } from '@/lib/i18n/t';
import { whyWrong } from '@/lib/puzzles/why';
import { tryMove } from '@/lib/puzzles/line';
import { spotOf, type Scene, type Side } from './scene';

// A lost moment as a comic strip: the move, what it overlooked, how it ended. The pieces talk, and every line they say is
// checked on the board first (who attacks, who guards, what is mate). What cannot be shown to be true is not said: the
// panel then has a caption and no bubble, or a line that claims nothing.

export type Words = { key: MsgKey; vars?: Vars };
export type Panel = Scene & {
  cap?: Words;
  /** `who`: the square that speaks; `under`: the bubble hangs below it; `beside`: it stands to its right */
  say?: Words & { who: string; under?: true; beside?: true };
  bang?: 'mate' | 'loss';
};

const other = (s: Side): Side => (s === 'w' ? 'b' : 'w');
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 };
/** One of several wordings, always the same one for the same position. */
const pick = <K extends MsgKey>(seed: string, keys: readonly K[]): K => keys[[...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % keys.length];
const tilt = (seed: string, by: number) => (seed.charCodeAt(0) + seed.charCodeAt(1)) % 2 ? by : -by;
const kingOf = (c: Chess, side: Side) => c.findPiece({ type: 'k', color: side })[0];
const guards = (c: Chess, q: string, side: Side) => c.attackers(q as Square, side);
const FILES = 'abcdefgh';
/** The squares next to `q`. */
const around = (q: string) => [-1, 0, 1].flatMap((f) => [-1, 0, 1].map((r) => [FILES.indexOf(q[0]) + f, Number(q[1]) + r] as const))
  .filter(([f, r]) => f >= 0 && f < 8 && r > 0 && r < 9).map(([f, r]) => `${FILES[f]}${r}`).filter((s) => s !== q) as Square[];

/** The king of `side` is mated: what holds him, as he can truly say it. */
function mated(c: Chess, side: Side, at: string): Words {
  const king = kingOf(c, side), near = around(king), own = (s: Square) => c.get(s)?.color === side;
  if (near.includes(at as Square)) { // he would take the piece that gives mate, were it not guarded
    const by = guards(c, at, other(side)).map((s) => c.get(s)!.type).sort((a, b) => VALUE[a] - VALUE[b])[0];
    if (by && by !== 'k') return { key: `comic.say.guarded.${by}` as MsgKey };
  }
  if (near.every(own)) return { key: 'comic.say.blocked' };
  const back = side === 'w' ? '1' : '8';
  if (king[1] === back && near.filter((s) => s[1] !== back).every((s) => own(s) && c.get(s)!.type === 'p')) return { key: 'comic.say.backrow' };
  return { key: 'comic.say.nowhere' };
}

/** The mover's pieces that the piece on `at` attacks and could win: nothing guards them, or they are worth more. */
const targets = (c: Chess, at: string, side: Side) => c.board().flat().filter((p) => p && p.color === side && p.type !== 'k'
  && guards(c, p.square, other(side)).includes(at as Square) && (VALUE[p.type] > VALUE[c.get(at as Square)!.type] || !guards(c, p.square, side).length)).map((p) => p!.square);

/** What the side to move wins by taking on `at`, both sides taking there with their cheapest piece as long as it pays. */
function wins(c: Chess, at: string): number {
  const [m] = c.moves({ verbose: true }).filter((x) => x.to === at).sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
  return m ? Math.max(0, VALUE[m.captured!] - wins(new Chess(m.after), at)) : 0;
}
/** Whether the piece that has just moved to `at` can stay there: whoever may take it is worth more, and would lose by it. */
const stays = (c: Chess, at: string) => !wins(c, at) && c.moves({ verbose: true }).filter((m) => m.to === at).every((m) => VALUE[m.piece] > VALUE[c.get(at as Square)!.type]);

/** What the piece that has just moved can say, before anyone knows how it ends. */
function first(c: Chess, m: Move): Words {
  const them = other(m.color), queen = c.findPiece({ type: 'q', color: them })[0];
  if (m.captured && !c.moves({ verbose: true }).some((x) => x.to === m.to)) return { key: `comic.say.free.${m.captured}` as MsgKey };
  if (m.captured) return { key: 'comic.say.take' };
  if (c.inCheck()) return { key: 'comic.say.check' };
  if (queen && guards(c, queen, m.color).includes(m.to)) return { key: 'comic.say.chase' };
  return { key: pick(m.before, ['comic.say.go1', 'comic.say.go2', 'comic.say.go3']) };
}

/** The strip of a mistake: `uci` played in `fen`, `line` what follows it (their reply first). One to three panels. */
export function mistakeStrip({ fen, uci, line, time }: { fen: string; uci: string; line: string[]; time?: string }): Panel[] {
  const c = new Chess(fen), mine = tryMove(c, uci);
  if (!mine) return [];
  const me = mine.color, them = other(me);
  const panels: Panel[] = [{ fen: mine.after, me, on: mine.to, ghost: mine.from, tone: 'sky', span: 3.5, tilt: tilt(uci, 6), dy: 0.45,
    cap: time ? { key: 'comic.cap.time', vars: { time } } : { key: 'comic.cap.play', vars: { move: mine.san } }, say: { ...first(c, mine), who: mine.to, under: true } }];
  const moves: Move[] = [];
  for (const u of line) { const m = tryMove(c, u); if (!m) break; moves.push(m); }
  const reply = moves[0];
  if (!reply) return panels;
  const mate = c.isCheckmate() && c.turn() === me, why = whyWrong(fen, uci, line);
  // what nobody looked at: the square they are about to land on, or the piece that comes out
  // en passant: the pawn they take is beside the square they land on, and only their pawn aims at it
  const passed = reply.isEnPassant(), on = passed ? `${reply.to[0]}${reply.from[1]}` : reply.to;
  const then = new Chess(mine.after), aim = passed ? [reply.from] : guards(then, on, them), cover = guards(then, on, me);
  if (reply.captured && (mate || why?.k === 'takes')) {
    const only = cover.length === 1 && cover[0] === kingOf(then, me);
    const key: MsgKey | undefined = passed ? undefined : !cover.length ? 'comic.say.alone' : only ? 'comic.say.onlyKing' : aim.length > 1 ? 'comic.say.aimed' : undefined;
    panels.push({ fen: mine.after, me, on, tone: 'sun', span: 2.9, tilt: tilt(on, 5), dy: 0.42, beams: aim,
      cap: { key: 'comic.cap.look', vars: { square: on } }, ...(key && { say: { key, who: on, under: true as const } }) });
  } else {
    const at = new Chess(reply.after), hits = stays(at, reply.to) ? targets(at, reply.to, me) : [];
    const say: Words | undefined = at.isCheckmate() ? undefined : reply.captured ? { key: 'comic.say.take' } : at.inCheck() ? { key: 'comic.say.check' }
      : hits.length > 1 ? { key: 'comic.say.fork', vars: { a: hits[0], b: hits[1] } }
        : why?.k === 'threat' ? { key: 'comic.say.threat' } : hits.length ? { key: 'comic.say.after', vars: { square: hits[0] } } : undefined;
    if (!at.isCheckmate()) panels.push({ fen: reply.after, me, on: reply.to, ghost: reply.from, tone: 'sun', span: 3.4, tilt: tilt(reply.to, 5), dy: 0.42,
      cap: { key: 'comic.cap.reply', vars: { move: reply.san } }, ...(say && { say: { ...say, who: reply.to, under: true as const } }) });
  }
  if (mate) panels.push(ending(moves.at(-1)!, me));
  else if (why?.k === 'takes') panels.push(ending(reply, me));
  else if (why?.k === 'loses' && moves[2]) panels.push(ending(moves[2], me));
  return panels;
}

/** The bad ending: `m`, their last move, mates or takes something. */
export function ending(m: Move, me: Side): Panel {
  const c = new Chess(m.after), over = c.isCheckmate(), king = kingOf(c, me);
  const base: Panel = { fen: m.after, me, on: m.to, tone: 'red', span: 3.9, tilt: tilt(m.to, 5), burst: true, dy: 0.45, bang: over ? 'mate' : 'loss' };
  if (!over) return { ...base, say: { key: pick(m.before, ['comic.say.mine1', 'comic.say.mine2']), who: m.to, under: true } };
  // the king speaks, so he has to be in the picture: the camera moves between the two, and back until both fit
  const [kx, ky] = spotOf({ ...base, span: 1, dx: 0, dy: 0, tilt: 0 }, king).map((v) => v - 0.5);
  const shown: Panel = { ...base, dx: kx * 0.4, dy: ky * 0.4 + 0.45, span: Math.min(7, Math.max(3.9, Math.max(Math.abs(kx), Math.abs(ky)) + 2.6)) };
  return { ...shown, say: { ...mated(c, me, m.to), who: king, under: true } };
}

/** The new ending, after the better move. `worry`: the square the mistake left alone. */
export function newEnding(fen: string, uci: string, worry?: string): Panel | undefined {
  const before = new Chess(fen), c = new Chess(fen), m = tryMove(c, uci);
  if (!m) return undefined;
  const me = m.color, them = other(me), queen = c.findPiece({ type: 'q', color: them })[0];
  const hits = (q: string) => guards(c, q, me).includes(m.to);
  const prey = stays(c, m.to) ? targets(c, m.to, them) : [];
  // your own piece that was attacked with nobody but the king on it, and that the piece which moved now guards
  worry ??= c.board().flat().find((p) => p && p.color === me && p.type !== 'k' && p.square !== m.to && hits(p.square) && guards(before, p.square, them).length > 0
    && guards(before, p.square, me).every((s) => before.get(s)!.type === 'k'))?.square;
  // squares the king may step to now that he could not before: read with the other side's turn passed
  const free = (pos: Chess) => { const k = kingOf(pos, me); return around(k).filter((s) => pos.get(s)?.color !== me && !guards(pos, s, them).length).length; };
  const say: Words = c.isCheckmate() ? { key: 'comic.say.mate' }
    : m.isKingsideCastle() || m.isQueensideCastle() ? { key: 'comic.say.home' }
      : m.captured ? { key: pick(m.before, ['comic.say.got1', 'comic.say.got2']) }
        : c.inCheck() ? { key: 'comic.say.check' }
          : prey.length > 1 ? { key: 'comic.say.fork', vars: { a: prey[0], b: prey[1] } }
            : queen && prey.includes(queen) ? { key: 'comic.say.shoo' }
              : worry && worry !== m.to && c.get(worry as Square)?.color === me && hits(worry) && !guards(before, worry, me).includes(m.from) ? { key: 'comic.say.cover', vars: { square: worry } }
                : m.piece === 'p' && around(kingOf(before, me)).includes(m.from) && free(c) > free(before) ? { key: 'comic.say.air' }
                  : { key: pick(m.before, ['comic.say.not2', 'comic.say.not3']) };
  return { fen: m.after, me, on: m.to, ghost: m.from, tone: 'calm', span: 3.6, tilt: tilt(uci, 4), dy: 0.4, cap: { key: 'comic.cap.new' }, say: { ...say, who: m.to, under: true } };
}

/** After a wrong try, on the last panel again: how that move ends, as far as the reply shows it. */
export function badEnding(fen: string, uci: string, line: string[]): Panel | undefined {
  const c = new Chess(fen), mine = tryMove(c, uci), why = mine && whyWrong(fen, uci, line);
  if (!mine) return undefined;
  if (!why) { // counting finds nothing lost yet: their reply is shown when it can say what it does (a check, two pieces at once; a trade alone is no bad ending)
    const reply = mistakeStrip({ fen, uci, line })[1];
    return reply?.say && reply.say.key !== 'comic.say.take' ? { ...reply, tone: 'red' } : undefined;
  }
  const moves = line.map((u) => tryMove(c, u)), m = why.k === 'loses' || why.k === 'mateNext' ? moves[2] : moves[0];
  if (!m) return undefined;
  const p = ending(m, mine.color);
  return why.k !== 'threat' ? { ...p, ghost: m.from } : { ...p, bang: undefined, burst: undefined, ghost: m.from, say: { key: 'comic.say.threat', who: m.to, under: true } };
}

/** Whether a wrong try ends as the game did: the same mate, or the same piece lost on the same square. */
export function sameEnding(a: Panel, b: Panel): boolean {
  const by = (p: Panel) => { const x = new Chess(p.fen).get(p.on as Square); return `${p.bang} ${p.on} ${x?.color}${x?.type}`; };
  const men = (p: Panel) => [...p.fen.split(' ')[0].replace(/[^a-z]/gi, '')].sort().join('');
  return !!a.bang && by(a) === by(b) && (a.bang === 'mate' || men(a) === men(b));
}

/** Think time in words up to a minute ("4 seconds"), as a clock reads it from there. */
export const timeWords = (secs: number, locale: string) => secs < 60 ? new Intl.NumberFormat(locale, { style: 'unit', unit: 'second', unitDisplay: 'long' }).format(Math.max(1, secs)) : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
