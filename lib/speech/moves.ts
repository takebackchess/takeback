import { Chess } from 'chess.js';
import type { T } from '@/lib/i18n/t';

/** SAN -> words for speech and screen readers (ruling 13), in the page's language ("Springer schlägt e5"). */
export function moveWords(san: string, t: T): string {
  const m = /^(?:(O-O-O|O-O)|([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=([QRBN]))?)([+#])?$/.exec(san);
  if (!m) return san;
  const [, castle, piece, file, rank, x, to, promo, check] = m;
  const from = file ?? rank;
  const name = piece && t(`blindfold.piece.${piece.toLowerCase() as 'k' | 'q' | 'r' | 'b' | 'n'}`);
  let out = castle ? t(castle === 'O-O' ? 'blindfold.say.castleShort' : 'blindfold.say.castleLong')
    : !name ? (x ? t('blindfold.say.pawnTakes', { from: file, to }) : to)
      : t(from ? (x ? 'blindfold.say.fromTakes' : 'blindfold.say.from') : x ? 'blindfold.say.takes' : 'blindfold.say.move', { piece: name, from: from ?? '', to });
  if (promo) out = t(`blindfold.say.promote.${promo.toLowerCase() as 'q' | 'r' | 'b' | 'n'}`, { move: out });
  return check ? t(check === '#' ? 'blindfold.say.mate' : 'blindfold.say.check', { move: out }) : out;
}

const PIECE_TOKENS: Record<string, string> = {
  king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', night: 'n', nite: 'n', pawn: 'p',
};

export type SpokenResult =
  | { ok: true; san: string }
  | { ok: false; reason: 'none' | 'ambiguous'; options?: string[] };

const NONE = { ok: false, reason: 'none' } as const;

/** Spoken text -> the one legal move it names (ruling 12). Spoken numbers are unsupported. */
export function parseSpoken(text: string, fen: string): SpokenResult {
  const t = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b([a-h])\s+([1-8])\b/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
  const game = new Chess(fen);
  const legal = game.moves({ verbose: true });

  const castle = /\bcastles?\b/.test(t);
  if (castle || /\b(short|long) castle\b/.test(t)) {
    const queenside = /\b(queenside|long)\b/.test(t);
    const kingside = /\b(kingside|short)\b/.test(t);
    if (queenside === kingside) return NONE;
    const hit = legal.find((m) => m.san.startsWith(queenside ? 'O-O-O' : 'O-O') && (queenside || !m.san.startsWith('O-O-O')));
    return hit ? { ok: true, san: hit.san } : NONE;
  }

  const tokens = t.split(' ').filter((w) => !['promote', 'promotes', 'to', 'equals', 'equal'].includes(w));
  const sqIdx = tokens.findIndex((w) => /^[a-h][1-8]$/.test(w));
  if (sqIdx < 0) return NONE;
  const before = tokens.slice(0, sqIdx);
  const after = tokens.slice(sqIdx + 1);
  const takes = before.some((w) => ['takes', 'captures', 'x'].includes(w));
  const words = before.filter((w) => w in PIECE_TOKENS);
  const fileTok = before.find((w) => /^[a-h]$/.test(w));
  // Unknown words (e.g. "three") mean we cannot trust the match.
  const known = (w: string) => w in PIECE_TOKENS || ['takes', 'captures', 'x'].includes(w) || /^[a-h]$/.test(w);
  if (!before.every(known) || !after.every((w) => w in PIECE_TOKENS)) return NONE;
  const promo = after.map((w) => PIECE_TOKENS[w])[0];
  const piece = words.length ? PIECE_TOKENS[words[0]] : 'p'; // shortcut: no piece word means pawn, as in SAN

  const hits = legal.filter(
    (m) =>
      m.to === tokens[sqIdx] &&
      m.piece === piece &&
      (!takes || m.captured !== undefined) &&
      (!fileTok || m.from[0] === fileTok) &&
      (!promo || m.promotion === promo),
  );
  if (hits.length === 0) return NONE;
  if (hits.length === 1) return { ok: true, san: hits[0].san };
  return { ok: false, reason: 'ambiguous', options: hits.map((m) => m.san).sort() };
}
