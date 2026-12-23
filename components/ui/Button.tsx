import Link from '@/components/LocaleLink';
import type { ButtonHTMLAttributes, ComponentProps } from 'react';

type Variant = 'primary' | 'secondary' | 'quiet';

const BASE =
  'btn inline-flex min-h-11 items-center justify-center gap-2 rounded-md py-2 leading-tight transition-[color,background-color,border-color,filter] duration-150 ' +
  'disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

// One grammar (D13): the hall-green plate for the single primary action of a view; a white sheet with an ink edge or
// an underlined ink link (.link) for everything else, red (text-danger) when it deletes. A pressed button (a chosen
// answer, a running mic) is ink: yellow is only "where you are".
// Padding and weight live per variant. Quiet has no side padding, so its underline is flush with the text around it:
// a row of links needs a gap (gap-x-5).
const VARIANTS: Record<Variant, string> = {
  // the border, in the plate's own colour, keeps the button's edge in forced colours
  primary: 'btn-go font-semibold no-underline border-[1.5px] border-plate px-5 bg-plate text-on-plate hover:text-on-plate hover:brightness-110',
  secondary: 'btn-plain font-semibold no-underline border-[1.5px] border-ink bg-surface px-4 text-ink hover:bg-surface-2 hover:text-ink ' +
    'aria-pressed:bg-ink aria-pressed:text-paper disabled:aria-pressed:opacity-100',
  quiet: 'link',
};

export function buttonClass(variant: Variant = 'secondary', extra = '') {
  return `${BASE} ${VARIANTS[variant]} ${extra}`.trim();
}

export function Button({ variant = 'secondary', className = '', type = 'button', ...props }: { variant?: Variant } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={buttonClass(variant, className)} {...props} />;
}

export function ButtonLink({ variant = 'secondary', className = '', ...props }: { variant?: Variant } & ComponentProps<typeof Link>) {
  return <Link className={buttonClass(variant, className)} {...props} />;
}
