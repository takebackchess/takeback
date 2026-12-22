import type { HTMLAttributes } from 'react';

// A sheet on the hall's wall: white, a ruled 1px edge, 2px corners, no shadow.
// .box marks it for globals.css: a section head opening a box takes the box's edge as its rule.
export const BOX = 'box rounded-md border border-rule bg-surface';

export function Panel({ as: Tag = 'div', className = '', ...props }: { as?: 'section' | 'div' | 'aside' } & HTMLAttributes<HTMLElement>) {
  return <Tag className={`${BOX} p-5 ${className}`.trim()} {...props} />;
}
