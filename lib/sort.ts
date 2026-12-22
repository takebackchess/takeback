export type Dir = 'asc' | 'desc';

/** `rows` by `value`, stable; a row with no value (a rate on too few games) comes last in both directions. */
export function sortRows<R>(rows: readonly R[], value: (r: R) => number | string | undefined, dir: Dir): R[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
    return sign * (typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y));
  });
}
