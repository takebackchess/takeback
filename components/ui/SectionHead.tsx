import type { HTMLAttributes, Ref } from 'react';

// The one section head: semibold, the title size, sentence case, a single hairline above (.section-head in
// globals.css), no ornament, no eyebrow. An h2 unless the outline needs an h3.
export function SectionHead({ as: Tag = 'h2', className = '', ref, ...props }: { as?: 'h2' | 'h3'; ref?: Ref<HTMLHeadingElement> } & HTMLAttributes<HTMLHeadingElement>) {
  return <Tag ref={ref} className={`section-head ${className}`.trim()} {...props} />;
}
