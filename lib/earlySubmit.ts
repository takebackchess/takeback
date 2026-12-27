declare global { interface Window { bsSent?: [HTMLFormElement, HTMLElement | null]; bsTaps?: string[] } }

/** For <head>. No form here is the browser's to send: one submitted before its page is ready would put what was typed
 *  into the address, and so send it to the server (262). It is held instead, for `sentEarly`. */
export const SUBMIT_SCRIPT = "addEventListener('submit',function(e){e.preventDefault();window.bsSent=[e.target,e.submitter]},true)";

/** For <head>. On a slow phone Otto's board is there seconds before it works: what is tapped until then is kept for
 *  `takeTaps`, and Otto is lifted at once as the sign that it was seen (343, app/comic.css). */
export const TAP_SCRIPT = "bsTaps=[];addEventListener('click',function(e){var b=e.target,s=b.dataset&&b.dataset.s;if(window.bsTaps&&b.tagName==='BUTTON'&&s){bsTaps.push(s);if(!b.tabIndex)document.documentElement.dataset.tap=''}},true)";
/** The squares tapped before the board worked. Once: from now on it answers itself. */
export function takeTaps(): string[] {
  const taps = window.bsTaps ?? [];
  window.bsTaps = undefined;
  delete document.documentElement.dataset.tap;
  return taps;
}

const works = new WeakSet<HTMLFormElement>();
/** A form's `ref`: once the form works, sends it if it was submitted before. Once only: a page left and come back to is
 *  the same form, given its ref again, and what it sent since is not to be sent twice (279). */
export const sentEarly = (form: HTMLFormElement | null) => {
  if (!form || works.has(form)) return;
  works.add(form);
  const [early, by] = window.bsSent ?? [];
  if (early !== form) return;
  window.bsSent = undefined;
  setTimeout(() => form.requestSubmit(by));
};
