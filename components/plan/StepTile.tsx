/** The week's sessions as a strip of squares, like a file of the board: played squares alternate two greens. */
export function WeekSquares({ done, target }: { done: number; target: number }) {
  return (
    <span aria-hidden="true" className="inline-flex overflow-hidden rounded-sm border border-rule-strong">
      {Array.from({ length: target }, (_, n) => (
        <span key={n} className={`size-3.5 ${n < done ? (n % 2 ? 'bg-[color-mix(in_srgb,var(--accent)_70%,var(--surface))]' : 'bg-accent') : n % 2 ? 'bg-rule' : 'bg-rule-strong'}`} />
      ))}
    </span>
  );
}
