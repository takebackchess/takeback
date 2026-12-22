import type { ReactNode, TableHTMLAttributes } from 'react';
import { ROW_CELLS, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';

/** A few figures on the ruled sheet, one per row: the figure, then what it counts. */
export function ScoreSheet({ rows, className = '', ...props }: { rows: [ReactNode, string][] } & TableHTMLAttributes<HTMLTableElement>) {
  return (
    <Sheet className={`max-w-[24rem] ${className}`} {...props}>
      <tbody>
        {rows.map(([value, label]) => (
          <tr key={label} className={ROW_CELLS}>
            <td className={`${ROW_FIGURE} w-24 tabular-nums`}>{value}</td>
            <td>{label}</td>
          </tr>
        ))}
      </tbody>
    </Sheet>
  );
}
