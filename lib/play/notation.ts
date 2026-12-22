import type { Locale } from '@/lib/i18n/config';

// Each language's piece letters, as typed in a move (Sf3, Кf3, Cf3), and the English letter chess.js reads for it.
// English letters keep working where they mean nothing else: all of them in de and ru; in es R is the king (Rey),
// so an English R is read as the king there, while K, Q, B and N stay free and pass through.
const LETTERS: Record<Locale, Record<string, string>> = {
  en: {},
  de: { D: 'Q', T: 'R', L: 'B', S: 'N' },
  ru: { Кр: 'K', Ф: 'Q', Л: 'R', С: 'B', К: 'N' },
  es: { R: 'K', D: 'Q', T: 'R', A: 'B', C: 'N' },
};

/** A typed move or line in the page language's piece letters, as English SAN. Pawn moves, castling and UCI
 *  (e2e4) have no capital letters and pass unchanged. */
export function sanFromLocal(text: string, locale: Locale): string {
  const keys = Object.keys(LETTERS[locale]).sort((a, b) => b.length - a.length); // Кр before К
  if (!keys.length) return text;
  return text.replace(new RegExp(keys.join('|'), 'g'), (l) => LETTERS[locale][l])
    // the piece of a promotion may be small (e7e8d); in es an r there is the English rook, as no pawn becomes a king
    .replace(/([18]=?)(\p{Ll})(?=[+#?!]*(?:\s|$))/gu, (all, at: string, l: string) => { const p = pieceFromLocal(l, locale); return p === 'k' ? all : at + p; });
}

/** One piece letter in the page language as the English one, keeping its case (the memory editor's colour). */
export function pieceFromLocal(letter: string, locale: Locale): string {
  const hit = Object.entries(LETTERS[locale]).find(([k]) => k.toLowerCase() === letter.toLowerCase());
  if (!hit) return letter;
  return letter === letter.toLowerCase() ? hit[1].toLowerCase() : hit[1];
}
