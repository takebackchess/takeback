/** A page's path as Vercel's analytics may have it: only the kind of page where the address names someone's game,
 *  homework, shared profile or comic (a shared link works for whoever has it). */
export const statsPath = (path: string) => path.replace(/^((?:\/[a-z]{2})?\/(?:games|homework|shared|comic))\/.+/, '$1/[id]');

/** The same for a full address, without its search and hash (a username, a position). */
export function statsUrl(href: string): string {
  const { origin, pathname } = new URL(href);
  return origin + statsPath(pathname);
}
