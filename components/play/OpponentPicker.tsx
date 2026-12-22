'use client';

import { useEffect, useState, type Ref } from 'react';
import { LEVELS } from '@/lib/bot/levels';
import type { OpponentSpec } from '@/lib/play/opponents';
import { useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';

// A radio drawn as a pill, as on /memory.
export const pill = 'flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-rule bg-surface px-3 has-[:checked]:border-accent has-[:checked]:bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] has-[:checked]:font-medium [&>input]:size-4 [&>input]:accent-[var(--accent)]';
export const legend = 'mb-2 font-bold';

type Colour = 'w' | 'b' | 'random';
let lastElo = 1500; // outlives remounts (setup -> game -> setup) so a chosen Elo isn't lost
let picked = false; // the player chose an opponent this session: the level default no longer applies
const choose = (v: OpponentSpec, onChange: (v: OpponentSpec) => void) => { picked = true; onChange(v); };
type Props = {
  value: OpponentSpec;
  onChange: (v: OpponentSpec) => void;
  colour?: { value: Colour; onChange: (v: Colour) => void; allowRandom: boolean };
  easiest?: boolean; // preselect the easiest bot at every level
  legendRef?: Ref<HTMLLegendElement>; // /play focuses the "Opponent" legend when it returns to setup
};

/** The opponent radios (bots and Stockfish with an Elo slider) and, optionally, the colour radios. */
export default function OpponentPicker({ value, onChange, colour, easiest = false, legendRef }: Props) {
  // remembered so switching to a bot and back keeps the chosen Elo
  const [elo, setElo] = useState(value.kind === 'stockfish' ? value.elo : lastElo);
  const t = useT();
  const { level, loaded } = usePrefs();
  // Preselect by level once prefs are in (new and club keep the easiest bot, today's default).
  useEffect(() => {
    if (loaded && !picked) onChange({ kind: 'bot', level: level === 'strong' && !easiest ? LEVELS[LEVELS.length - 1].id : LEVELS[0].id });
  }, [loaded, level, easiest]); // eslint-disable-line react-hooks/exhaustive-deps -- onChange is a fresh closure each render
  const pick = (v: OpponentSpec) => choose(v, onChange);
  const colours = (['w', 'b', 'random'] as const).filter((v) => v !== 'random' || colour?.allowRandom);
  return (
    <>
      <fieldset>
        <legend ref={legendRef} tabIndex={legendRef ? -1 : undefined} className={`${legend} outline-none`}>{t('play.opponent')}</legend>
        <div className="flex flex-wrap gap-2">
          {LEVELS.map((l) => (
            <label key={l.id} className={pill}>
              <input type="radio" name="opponent" checked={value.kind === 'bot' && value.level === l.id} onChange={() => pick({ kind: 'bot', level: l.id })} />
              {t(`play.bot.${l.id}`)} <span className="font-normal text-ink-soft tabular-nums">({t('play.about', { n: l.about })})</span>
            </label>
          ))}
          <label className={pill}>
            <input type="radio" name="opponent" checked={value.kind === 'stockfish'} onChange={() => pick({ kind: 'stockfish', elo })} />
            Stockfish
          </label>
        </div>
        {value.kind === 'stockfish' && (
          <div className="mt-3 flex max-w-sm items-center gap-3">
            <input type="range" aria-label={t('play.stockfishElo')} min={1320} max={3190} step={10} value={elo} className="min-h-11 min-w-0 flex-1 accent-[var(--accent)]"
              onChange={(e) => { lastElo = Number(e.target.value); setElo(lastElo); pick({ kind: 'stockfish', elo: Number(e.target.value) }); }} />
            <span className="w-24 font-bold tabular-nums">{t('play.elo', { elo })}</span>
          </div>
        )}
      </fieldset>
      {colour && (
        <fieldset>
          <legend className={legend}>{t('play.yourColour')}</legend>
          <div className="flex flex-wrap gap-2">
            {colours.map((v) => (
              <label key={v} className={pill}>
                <input type="radio" name="colour" checked={colour.value === v} onChange={() => colour.onChange(v)} />
                {t(`play.colour.${v}`)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}
