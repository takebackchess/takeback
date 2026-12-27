import type { ReactNode } from 'react';
import Link from '@/components/LocaleLink';
import type { Scene } from '@/lib/comic/scene';
import { PanelArt } from './Panel';

/** A lesson as a drawn cover in a `c-covers` list: the silent drawing, the title (the link, stretched over the whole
 *  cover), a line about it, and `state` below. */
export default function Cover({ art, href, label, title, text, state }: { art: Scene; href: string; label?: string; title: string; text: string; state: ReactNode }) {
  return (
    <li className="c-cover">
      <div className="c-panel"><PanelArt p={art} /></div>
      <div className="min-w-0">
        <Link href={href} aria-label={label} className="c-cover-title">{title}</Link>
        <p className="text-ink-soft">{text}</p>
        {state}
      </div>
    </li>
  );
}
