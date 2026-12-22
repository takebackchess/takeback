import { cloneElement, useId, type ReactElement, type ReactNode } from 'react';

// A field: a white box, 4px corners, its 1px edge in the soft ink so it keeps 3:1 (WCAG 1.4.11).
const CONTROL =
  'mt-1.5 block w-full min-h-11 rounded-sm border border-ink-soft bg-surface px-3 py-2 text-ink' +
  // a file input's button drawn like a secondary button, not the browser's own
  ' file:me-3 file:cursor-pointer file:rounded-sm file:border file:border-rule file:bg-surface-2 file:px-3 file:py-1 file:font-medium file:text-ink';

type ControlProps = { className?: string; 'aria-describedby'?: string };

// The hint sits outside the <label> so the control's accessible name is exactly `label`.
export function Field({ label, hint, children }: { label: ReactNode; hint?: string; children: ReactElement<ControlProps> }) {
  const hintId = useId();
  const control = cloneElement(children, {
    className: `${CONTROL} ${children.props.className ?? ''}`.trim(),
    ...(hint ? { 'aria-describedby': [hintId, children.props['aria-describedby']].filter(Boolean).join(' ') } : {}),
  });
  return (
    <div>
      <label className="block">
        <span className="block text-sm font-medium">{label}</span>
        {control}
      </label>
      {hint && <p id={hintId} className="mt-1 text-sm text-ink-soft">{hint}</p>}
    </div>
  );
}
