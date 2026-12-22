import { Button } from './Button';

// A page's body while it loads, under its own header: a still grey block (no shimmer), its words for screen readers
// only. `className` sets its height (h-40 by default).
export function Placeholder({ label, className = 'h-40' }: { label: string; className?: string }) {
  return <div aria-busy="true" className={`rounded-md border border-rule bg-surface-2 ${className}`}><span className="sr-only">{label}</span></div>;
}

// A page's body when its data didn't load: what went wrong, and a button to try again.
export function LoadFailed({ message, retry, retryLabel }: { message: string; retry: () => void; retryLabel: string }) {
  return (
    <div role="alert">
      <p className="text-ink-soft">{message}</p>
      <Button className="mt-2" onClick={retry}>{retryLabel}</Button>
    </div>
  );
}
