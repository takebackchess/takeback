/** Why the last result could not be stored, for <SaveFailed>: it stays over whatever comes next until one is stored again (288). */
type Failure = { n: number; error: string; full: boolean } | null;
let failure: Failure = null;
let quiet: string | null = null; // the page "Got it" was pressed on: nothing more is said there until a save works again or you ask for one yourself (329)
const here = () => (typeof location === 'undefined' ? '' : location.pathname);
const heard = new Set<() => void>();
const set = (f: Failure) => { failure = f; heard.forEach((run) => run()); };
export const saveFailure = () => failure;
export const subscribeSaves = (run: () => void) => { heard.add(run); return () => { heard.delete(run); }; };
export const hideSaveFailure = () => { quiet = here(); set(null); };
export const sayAgain = () => { quiet = null; };

/** The browser says the storage is full; Dexie may wrap that in an error of its own. */
const isFull = (e: unknown): boolean => !!e && ((e as Error).name === 'QuotaExceededError' || isFull((e as { inner?: unknown }).inner));

/** What went wrong, in one line: Dexie puts the browser's own error under its message, saying it twice (325). */
export const errorLine = (e: unknown) => (e as Error).message.split('\n')[0];

/** Every save of a result goes through here, so its failure is said. The caller gets the same promise, error and all. */
export function saveResult<T>(save: Promise<T>): Promise<T> {
  save.then(() => { quiet = null; if (failure) set(null); }, (e) => {
    if (quiet === here()) return;
    quiet = null;
    set({ n: (failure?.n ?? 0) + 1, error: errorLine(e).replace(/\.$/, ''), full: isFull(e) });
  });
  return save;
}
