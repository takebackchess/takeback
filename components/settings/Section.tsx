import type { HTMLAttributes } from 'react';
import { GROUP } from '@/components/settings/Entry';

/** A Settings group on the entry form's sheet: on an ink rule, its head (GroupHead) first, then its rows. A group of
 *  one row has no head: the row's label names it (aria-labelledby), and it sits on the soft rule (`row`). */
export function Section({ className = '', row = false, ...props }: HTMLAttributes<HTMLElement> & { row?: boolean }) {
  return <section className={`${row ? '' : GROUP} ${className}`.trim()} {...props} />;
}
