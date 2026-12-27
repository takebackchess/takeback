// Server-safe (no Dexie): the layout inlines THEME_SCRIPT, lib/settings.ts keeps the mirror up to date.
/** The per-device mirror of the theme setting, readable synchronously before paint. */
export const THEME_KEY = 'bs-theme';
/** Mirrors of the board colours (no value = book, the solid printed-diagram board) and coordinates ('off' hides them). */
export const BOARD_KEY = 'bs-board';
export const BOARDS = ['book', 'diagram', 'wood', 'slate', 'green', 'blue', 'paper'] as const;
export const COORDS_KEY = 'bs-coords';

// Runs in <head> before the body paints. No attribute means "follow the device".
/** Set once this browser has a game or something solved: the home page then opens on your training, not the introduction. */
export const RETURNING_KEY = 'blindspot:returning';
/** Set once a panel of Otto's comic was drawn here: the front page then waits for the page you are on (app/comic.css .o-home). */
export const OTTO_KEY = 'blindspot:otto';
// All run before the first paint, so neither the theme nor the home page flips after load.
export const THEME_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;if(localStorage.getItem(${JSON.stringify(RETURNING_KEY)})==='1')document.documentElement.dataset.returning='';if(localStorage.getItem(${JSON.stringify(OTTO_KEY)})==='1')document.documentElement.dataset.otto='';var b=localStorage.getItem(${JSON.stringify(BOARD_KEY)});if(${JSON.stringify(BOARDS.slice(1))}.indexOf(b)>=0)document.documentElement.dataset.board=b;if(localStorage.getItem(${JSON.stringify(COORDS_KEY)})==='off')document.documentElement.dataset.coords='off'}catch(e){}`;
