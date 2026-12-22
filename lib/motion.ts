// "62" or "62.3" -> the number and its decimals; anything else (a dash, "3 / 7") is not counted.
export function countable(text: string): { n: number; dec: number } | undefined {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text);
  return m ? { n: +text, dec: m[2]?.length ?? 0 } : undefined;
}
