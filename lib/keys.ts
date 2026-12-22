const CODE: Record<string, string> = { '[': 'BracketLeft', ']': 'BracketRight' };

/** A letter or bracket shortcut. The typed character wins on Latin layouts (AZERTY, Dvorak, Colemak);
 *  on others (Russian, Hebrew) the physical QWERTY key stands in. */
export const keyIs = (e: Pick<KeyboardEvent, 'key' | 'code'>, k: string) => {
  const typed = e.key.toLowerCase();
  if (k in CODE) return typed === k || (typed !== '[' && typed !== ']' && e.code === CODE[k]);
  if (/^[a-z]$/.test(typed)) return typed === k;
  // only a letter of another script (Cyrillic, Hebrew) falls back; punctuation on that key is its own
  return /^\p{L}$/u.test(typed) && e.code === `Key${k.toUpperCase()}`;
};
