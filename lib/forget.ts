/** Forgets what Takeback keeps in this browser outside the database, but for the keys in `keep`. */
export function forgetKeys(...keep: string[]) {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('blindspot:') && !keep.includes(k)) localStorage.removeItem(k);
  } catch { /* storage blocked: nothing kept there either */ }
}
