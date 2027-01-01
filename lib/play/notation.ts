import type { Locale } from '@/lib/i18n/config';
import { splitPieces } from '@/lib/figurine';

// Each language's piece letters, as typed in a move (Sf3, Кf3, Cf3), and the English letter chess.js reads for it.
// English letters keep working where they mean nothing else: all of them in de and ru; in es R is the king (Rey),
// so an English R is read as the king there, while K, Q, B and N stay free and pass through.
const LETTERS: Record<Locale, Record<string, string>> = {
  en: {},
  de: { D: 'Q', T: 'R', L: 'B', S: 'N' },
  ru: { Кр: 'K', Ф: 'Q', Л: 'R', С: 'B', К: 'N' },
  es: { R: 'K', D: 'Q', T: 'R', A: 'B', C: 'N' },
};

// What a Russian keyboard writes for the files: the look-alikes а с е (and в for b), and the letters of the same sound.
// Small с and ф are a piece's letter too: smallPiece below tells them apart.
const FILES: Record<string, string> = { а: 'a', б: 'b', в: 'b', с: 'c', д: 'd', е: 'e', ф: 'f', г: 'g', н: 'h' };
const FILE = 'абвсдефгн';
/** A move that starts with a small piece letter, as a phone writes it. No pawn moves from с to с4 or to f4, so that is the
 *  bishop; схd5 is the pawn's capture, as written; сd5 may be either one, so it stays as typed and is asked again (234). */
const smallPiece = (typed: string, l: string, x: string, to: string) => {
  const file = FILES[l], near = file && Math.abs(file.charCodeAt(0) - to.charCodeAt(0)) === 1;
  if (near) return x ? file + x : typed;
  return LETTERS.ru[l[0].toUpperCase() + l.slice(1)] + x;
};
const RU: [RegExp, string | ((...m: string[]) => string)][] = [
  [/[оО]-[оО](-[оО])?/g, (s) => (s.length > 3 ? 'O-O-O' : 'O-O')],
  [new RegExp(`х(?=[a-h${FILE}][1-8])`, 'g'), 'x'], // the Cyrillic х of a capture
  [new RegExp(`[${FILE}](?=[1-8])`, 'g'), (l) => FILES[l]], // the file of a square
  // the file a move starts from: еxd5, Кbд7. вc4 stays, as it may be meant as a bishop; вxc3 and Лвc1 can't be
  [/(?<![\p{L}\d])(кр|[клсф])(x?)(?=([a-h])[1-8])/gu, smallPiece],
  [/(?:[абдегн]|(?<=[KQRBN])[сф])(?=x?[a-h][1-8])/g, (l) => FILES[l]],
  [/в(?=x[a-h][1-8])|(?<=[KQRBN])в(?=[a-h][1-8])/g, 'b'],
];

/** Squares, captures and castling typed with Russian letters (е4, еxд5, О-О) in Latin ones; other languages pass. */
export const latinSquares = (text: string, locale: Locale): string =>
  (locale === 'ru' ? RU.reduce((s, [re, to]) => s.replace(re, to as string), text) : text);

/** A typed move or line in the page language's letters, as English SAN. In Latin letters, pawn moves, castling and
 *  UCI (e2e4) have no capital letters and pass unchanged. */
export function sanFromLocal(text: string, locale: Locale): string {
  const keys = Object.keys(LETTERS[locale]).sort((a, b) => b.length - a.length); // Кр before К
  if (!keys.length) return text;
  return latinSquares(text.replace(new RegExp(keys.join('|'), 'g'), (l) => LETTERS[locale][l]), locale)
    // the piece of a promotion may be small (e7e8d); in es an r there is the English rook, as no pawn becomes a king
    .replace(/([18]=?)(\p{Ll})(?=[+#?!]*(?:\s|$))/gu, (all, at: string, l: string) => { const p = pieceFromLocal(l, locale); return p === 'k' ? all : at + p; });
}

/** A typed move for a text printed with figurines, which read English letters: the English SAN, so a Spanish R shows a
 *  king and not a rook (444). What is no move stays as typed. */
export function typedMove(text: string, locale: Locale): string {
  const san = sanFromLocal(text, locale);
  return splitPieces(san).length > 1 ? san : text;
}

/** An English piece letter as the page language writes it: the knight's N is S in German. */
export const localPiece = (letter: string, locale: Locale): string =>
  Object.entries(LETTERS[locale]).find(([, en]) => en === letter)?.[0] ?? letter;

/** An English SAN move as the page language writes it, for text with no figurines (a link's name). */
export const localSan = (san: string, locale: Locale) => splitPieces(san).map((p, i) => (i % 3 === 1 ? localPiece(p, locale) : p)).join('');

/** One piece letter in the page language as the English one, keeping its case (the memory editor's colour). */
export function pieceFromLocal(letter: string, locale: Locale): string {
  const hit = Object.entries(LETTERS[locale]).find(([k]) => k.toLowerCase() === letter.toLowerCase());
  if (!hit) return letter;
  return letter === letter.toLowerCase() ? hit[1].toLowerCase() : hit[1];
}
