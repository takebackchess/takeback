'use client';

import { useT } from '@/components/i18n/I18nProvider';

const check = 'flex min-h-11 items-center gap-3 font-bold';
const box = 'size-5 accent-[var(--accent)]';

type Props = { readAloud: boolean; setReadAloud: (on: boolean) => void; voice: boolean; setVoice: (on: boolean) => void; canListen: boolean };

/** "Read moves aloud" and, where the browser can listen, "Use voice" with its privacy notice. */
export default function SpeechToggles({ readAloud, setReadAloud, voice, setVoice, canListen }: Props) {
  const t = useT();
  const english = t('play.speech.englishOnly'); // empty in English
  return (
    <div className="max-w-[40rem] space-y-1">
      <label className={check}>
        <input type="checkbox" className={box} checked={readAloud} onChange={(e) => setReadAloud(e.target.checked)} />
        {t('play.speech.readAloud')}
      </label>
      {canListen ? (
        <div>
          <label className={check}>
            <input type="checkbox" className={box} checked={voice} onChange={(e) => setVoice(e.target.checked)} />
            {t('play.speech.useVoice')}
          </label>
          <p className="note text-sm text-ink-soft">{t('play.speech.notice')}</p>
        </div>
      ) : (
        <p className="note text-sm text-ink-soft">{t('play.speech.unsupported')}</p>
      )}
      {english && <p className="text-sm text-ink-soft">{english}</p>}
    </div>
  );
}
