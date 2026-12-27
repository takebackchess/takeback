import type { HTMLAttributes, ReactNode } from 'react';
import { PieceLetter } from './PieceLetter';
import { splitMoves, splitPieces } from '@/lib/figurine';

// Moves as a chess book prints them: each piece letter becomes a figurine. The letter stays in the text, painted
// over by the piece (.fig in globals.css), so screen readers and copying still get "Nf3" ("Sf3" in German). Text that holds no
// move (an eval, a name, the words of a sentence) passes through unchanged, so a whole status line can go through it.
// Each run of moves, and each signed number, is isolated as an LTR element, not with invisible marks that
// would be copied along: in a Hebrew sentence "exd5+" would otherwise read "+exd5", "12... Nf6" "Nf6 ...12" and
// "−8%" "8%−". A piece move is kept on one line, as a line may break after its figurine (an inline block).
const pieces = (run: string) => {
  const parts = splitPieces(run);
  return parts.flatMap((p, i): ReactNode[] => i % 3 === 0 ? [p] : i % 3 === 1
    ? [<span key={i} className="whitespace-nowrap"><span className={`fig fig-${p}`}><PieceLetter p={p} /></span>{parts[i + 1]}</span>] : []);
};

export const figurines = (text: string, letters = false) =>
  splitMoves(text).map((p, i): ReactNode => i % 2 ? <bdi key={i} dir="ltr">{letters ? p : pieces(p)}</bdi> : p);

// A move or a line of moves, isolated in a <bdi> as moves sit inside Hebrew sentences.
export function San({ children, ...props }: { children: string } & HTMLAttributes<HTMLElement>) {
  return <bdi {...props}>{figurines(children)}</bdi>;
}

// For <T components>: a move inside a translated sentence ("<m>Nf3</m>").
export const sanTag = (s: string) => <San>{s}</San>;
