import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SectionHead } from '@/components/ui/SectionHead';
import { buttonClass } from '@/components/ui/Button';
import { optionClass } from '@/components/ui/Segmented';

// D11, one grammar: one section head, the plate only for the primary action, a chosen option filled grey.
describe('one design grammar', () => {
  it('sets a section head as an h2 (or an h3) with its id, nothing but the one head class', () => {
    expect(renderToStaticMarkup(createElement(SectionHead, { id: 'x-h' }, 'Leaks'))).toBe('<h2 class="section-head" id="x-h">Leaks</h2>');
    expect(renderToStaticMarkup(createElement(SectionHead, { as: 'h3', className: 'mt-4' }, 'List'))).toBe('<h3 class="section-head mt-4">List</h3>');
  });
  it('plates only the primary button; the rest are a light box or an underlined ink link', () => {
    expect(buttonClass('primary')).toMatch(/bg-plate.*text-on-plate/);
    for (const v of ['secondary', 'quiet'] as const) expect(buttonClass(v)).not.toContain('bg-plate');
    expect(buttonClass('secondary')).toMatch(/border-ink.*bg-surface.*text-ink/); // D13: a white sheet with an ink edge
    expect(buttonClass('quiet')).toMatch(/^(?!.*(no-underline|text-accent)).*\blink\b/);
    for (const v of ['primary', 'secondary', 'quiet'] as const) expect(buttonClass(v)).not.toMatch(/smallcaps|scale-/);
  });
  it('fills a chosen option in ink, never yellow (where you are) nor the plate', () => {
    expect(optionClass(true)).toMatch(/\bbg-ink\b/);
    expect(optionClass(true)).not.toMatch(/\bbg-now\b/);
    expect(buttonClass('secondary')).not.toMatch(/aria-pressed:bg-now/);
    expect(optionClass(true)).not.toContain('plate');
    expect(optionClass(false)).not.toContain('bg-surface-2');
  });
});
