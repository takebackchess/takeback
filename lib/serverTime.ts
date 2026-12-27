// What the server's clock says, for the few times this device's own can't be trusted: a date far ahead was written by a
// clock that ran ahead, or is read by one that runs behind, and only a second clock can tell which.
let ahead: number | undefined; // the server's clock less this device's, once an answer has said so on this visit
let asked: Promise<void> | undefined;

/** Notes the `Date` header of an answer. */
export function noteServerTime(date: string | null) {
  const t = Date.parse(date ?? '');
  if (t) ahead = t - Date.now();
}
/** `now` by the server's clock; undefined while it is not known. */
export const serverNow = (now: number) => (ahead === undefined ? undefined : now + ahead);
/** Asks for the server's time, once a visit; with no answer it stays unknown. */
export const askServerTime = () => (ahead === undefined
  ? asked ??= fetch('/api/auth/session', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(4000) }).then((r) => noteServerTime(r.headers.get('date')), () => { /* offline */ })
  : Promise.resolve());
/** For tests: a new visit. */
export const forgetServerTime = () => { ahead = asked = undefined; };
