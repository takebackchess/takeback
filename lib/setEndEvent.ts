/** A set of positions is over: the menu counts what is due again (components/Nav.tsx). */
export const SET_END_EVENT = 'takeback:set-end';
export const sendSetEnd = () => { window.dispatchEvent(new Event(SET_END_EVENT)); };
