'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { ButtonLink } from '@/components/ui';
import { getPicks, TRIO } from '@/lib/openings/picks';
import { after, guide } from '@/lib/openings/guides';
import { useLiveBoard } from '@/lib/solo';
import MiniBoard from './MiniBoard';

const BOARDS = TRIO.w.map((id) => after(guide(id)!.line).fen);

/** The way in to /openings/find. `once`: only until the page was opened (Today points at it, and then lets it be). */
export default function FindDoor({ once, primary, className = '' }: { once?: boolean; primary?: boolean; className?: string }) {
  const t = useT();
  const [show, setShow] = useState(!once);
  const solving = useLiveBoard(); // three more boards under the one being solved are in the way
  useEffect(() => { if (once) getPicks().then((p) => setShow(!p.seen), () => {}); }, [once]);
  if (!show || solving) return null;
  return (
    <section aria-labelledby="find-door" data-testid="find-door" className={`flex flex-col gap-x-10 gap-y-5 lg:flex-row lg:items-center ${className}`}>
      <div className="grid w-full max-w-[26rem] shrink-0 grid-cols-3 gap-3 lg:w-[26rem]">{BOARDS.map((fen) => <MiniBoard key={fen} fen={fen} />)}</div>
      <div className="max-w-[40rem] space-y-3">
        <h2 id="find-door" className="text-section font-display font-bold">{t('openings.find.title')}</h2>
        <p>{t('openings.find.door')}</p>
        <ButtonLink variant={primary ? 'primary' : 'secondary'} href="/openings/find">{t('openings.find.go')}</ButtonLink>
      </div>
    </section>
  );
}
