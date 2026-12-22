const COUNT = 32; // keys joke.0 to joke.31 in messages/<locale>/jokes.json

/** Message keys, joke.<n>. */
export const JOKES: string[] = Array.from({ length: COUNT }, (_, n) => `joke.${n}`);

/** The joke for a seed; any integer works, negative ones included. */
export const pickJoke = (seed: number): string => JOKES[((Math.trunc(seed) % COUNT) + COUNT) % COUNT];

/** A small stable hash, so each placement (`at`) gets its own offset into the list. */
export const placeSeed = (at: string) => [...at].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1_000_003, 7);
