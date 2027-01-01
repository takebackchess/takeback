'use client';

import { useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import { tryMove } from '@/lib/puzzles/line';
import { numbered } from '@/lib/puzzles/deep';
import { signOf } from '@/components/review/classes';
import { T } from '@/components/i18n/T';
import { useT } from '@/components/i18n/I18nProvider';
import { loadSelf, type Reason } from '@/lib/review/self';
import type { MistakeRow } from '@/lib/types';
import { San } from '@/components/chess/San';

const BDI = { m: (s: string) => <San className="font-medium">{s}</San> };

// After the answer to a mistake card: the engine line it accepts, then what the game move was and what it cost, and
// what you said of it in your own review of the game (lib/review/self.ts): the reason, and your note on the move.
// Shared by the mistakes page and the review queue (app/[locale]/due).
export default function MistakeNote({ m, solution }: { m: MistakeRow; solution: string[] }) {
  const t = useT();
  const [own, setOwn] = useState<{ note?: string; reason?: Reason }>({});
  useEffect(() => {
    let alive = true;
    loadSelf(m.gameId).then((s) => alive && setOwn({ note: s?.notes?.[m.ply], reason: s?.reasons?.[m.ply] }), () => {});
    return () => { alive = false; };
  }, [m.gameId, m.ply]);
  const played = tryMove(new Chess(m.fen), m.playedUci)?.san ?? m.playedUci;
  const glyph = signOf(m.cls, m.winDrop), sign = glyph && glyph !== 'missed' ? glyph : ''; // the lost win's sign is a drawing, no letters
  return (
    <div data-testid="mistake-why" className="space-y-1">
      <p className="tabular-nums"><T k="puzzles.mistake.line" vars={{ line: numbered(m.fen, solution, 0, true) }} components={BDI} /></p>
      <p><T k="puzzles.mistake.inGame" vars={{ move: played + sign, drop: Math.round(m.winDrop) }} components={BDI} /></p>
      {own.reason && <p data-testid="mistake-reason"><span className="font-medium">{t('self.reason.said')}</span> {t(`self.reason.${own.reason}`)}</p>}
      {own.note && <p data-testid="mistake-own-note" className="max-w-[40rem] whitespace-pre-line break-words"><span className="font-medium">{t('self.yourNote')}</span> {own.note}</p>}
    </div>
  );
}
